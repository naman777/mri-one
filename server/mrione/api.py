"""MRI-one research service: versioned HTTP API (FastAPI)."""
from __future__ import annotations

import json
import logging
import secrets
import shutil
import threading
from typing import Literal, Optional

from fastapi import Depends, FastAPI, File, Form, Header, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import config, db, demo, detection, engine, exports, services
from .errors import ApiError

log = logging.getLogger("mrione.api")

app = FastAPI(
    title="MRI-one Research Service",
    version=config.API_VERSION,
    description=("Dataset Drop Lab API: import breast MRI slices, check scanner groups, plan a scanner edit, run it as a "
                 "job and export a reproducible record. Use a workspace token (`Authorization: Bearer <token>`). "
                 "Outputs are synthetic research images, not for diagnosis."),
)


# ---------------------------------------------------------------- errors

def _error(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    return JSONResponse(status_code=status, content=dict(code=code, message=message, details=details or {},
                                                         trace_id=secrets.token_hex(8)))


@app.exception_handler(ApiError)
async def api_error(_: Request, e: ApiError):
    return _error(e.status, e.code, e.message, e.details)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, e: RequestValidationError):
    errs = [dict(loc=list(x.get("loc", [])), msg=x.get("msg")) for x in e.errors()]
    return _error(422, "validation_error", "The request is not valid: " + "; ".join(
        f"{'.'.join(str(p) for p in x['loc'][1:])}: {x['msg']}" for x in errs), dict(errors=errs))


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, e: StarletteHTTPException):
    code = {404: "not_found", 405: "method_not_allowed"}.get(e.status_code, "http_error")
    return _error(e.status_code, code, str(e.detail))


@app.exception_handler(Exception)
async def unexpected(_: Request, e: Exception):
    log.exception("unhandled error")
    return _error(500, "internal_error", "Something went wrong on the server. The error was logged.")


# ---------------------------------------------------------------- auth and idempotency

def workspace(authorization: Optional[str] = Header(None)) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise ApiError(401, "unauthorized", "Send a workspace token: Authorization: Bearer <token>.")
    ws = config.TOKENS.get(authorization.split(" ", 1)[1].strip())
    if not ws:
        raise ApiError(401, "unauthorized", "The workspace token is not valid.")
    return ws


def idempotent(ws: str, route: str, key: Optional[str], payload, status: int, fn):
    if not key:
        return JSONResponse(status_code=status, content=fn())
    h = services.body_hash(payload)
    with db.connect() as con:
        prior = db.one(con, "SELECT * FROM idempotency WHERE workspace=? AND route=? AND key=?", ws, route, key)
    if prior:
        if prior["body_hash"] != h:
            raise ApiError(409, "idempotency_conflict", "This Idempotency-Key was already used with a different request body.")
        return JSONResponse(status_code=prior["status"], content=prior["response"])
    result = fn()
    with db.tx() as con:
        con.execute("INSERT OR IGNORE INTO idempotency VALUES (?,?,?,?,?,?,?)",
                    (ws, route, key, h, status, db.dumps(result), db.now()))
    return JSONResponse(status_code=status, content=result)


# ---------------------------------------------------------------- request models

class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class NewDataset(Strict):
    name: str = Field(min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=500)


class RenameDataset(Strict):
    name: str = Field(min_length=1, max_length=120)


class NewPlan(Strict):
    validation_id: str = Field(min_length=1)
    recipe: Literal["augment", "harmonise"]
    target: dict
    preset_id: Optional[str] = None
    seed: int = Field(42, ge=0)
    max_edits: Optional[int] = Field(None, ge=0)


class NewJob(Strict):
    plan_id: str = Field(min_length=1)
    mode: Literal["preview", "batch"]
    item_id: Optional[str] = Field(None, description="Preview only: the eligible slice to preview (default: the plan's sample).")


class DemoEdit(Strict):
    case_id: str = Field(min_length=1, max_length=20)
    seed: Optional[int] = Field(None, ge=0, le=2**31 - 1, description="Default: the seed used in the best-cases gallery.")


class NewExport(Strict):
    include_previews: bool = True
    allow_partial: bool = False


# ---------------------------------------------------------------- service

@app.on_event("startup")
def _startup():
    db.init()
    with db.connect() as con:
        stuck = [r[0] for r in con.execute("SELECT id FROM exports WHERE status IN ('queued','building')")]
    for eid in stuck:
        threading.Thread(target=exports.build, args=(eid,), daemon=True).start()


@app.get("/healthz", tags=["service"])
def healthz():
    return dict(status="ok", summary="API process is running.")


@app.get("/readyz", tags=["service"])
def readyz():
    checks = {}
    checks["storage"] = config.DATA_DIR.exists() and shutil.disk_usage(config.DATA_DIR).free > 500 * 1024 * 1024
    checks["model_files"] = all(p.exists() for p in (config.EDITOR_CKPT, config.PREDICTOR_CKPT, config.ECHO_STATS))
    w = services.worker_alive()
    checks["worker"] = bool(w and w["alive"])
    checks["gpu_worker_configured"] = bool(config.MODAL_URL and config.MODAL_SECRET)
    ok = checks["storage"] and checks["model_files"] and checks["worker"]
    summary = "Ready." if ok else "Not ready: " + ", ".join(k for k in ("storage", "model_files", "worker") if not checks[k])
    return JSONResponse(status_code=200 if ok else 503,
                        content=dict(status="ready" if ok else "not_ready", summary=summary, checks=checks,
                                     worker_heartbeat_age_s=w["age_s"] if w else None, model_version=engine.model_version()))


@app.get("/v1/capabilities", tags=["service"])
def capabilities(ws: str = Depends(workspace)):
    return dict(services.capabilities(), workspace=ws)


# ---------------------------------------------------------------- datasets

@app.get("/v1/demo/cases", tags=["live demo"])
def demo_cases(ws: str = Depends(workspace)):
    return dict(data=demo.cases(), gpu=bool(config.MODAL_URL and config.MODAL_SECRET))


@app.post("/v1/demo/edits", tags=["live demo"])
def demo_edit(body: DemoEdit, ws: str = Depends(workspace)):
    """Edit one best-case slice now and return its denoising trajectory, reader verdicts and maps."""
    return demo.run(body.case_id, body.seed)


@app.post("/v1/demo/detection", tags=["live demo"])
def demo_detection(
    ws: str = Depends(workspace),
    case_id: str | None = Form(None, max_length=20),
    file: UploadFile | None = File(None),
    manufacturer: Literal["GE", "Siemens"] | None = Form(None),
    echo_time_ms: float | None = Form(None, gt=0),
):
    """Stream the original score, denoising frames and edited score for a 1.5 T slice."""
    if (case_id is None) == (file is None):
        raise ApiError(422, "input_required", "Choose one example or upload one slice.")
    if case_id is not None:
        scan = detection.example(case_id)
    else:
        try:
            scan = detection.upload(file.file.read(config.MAX_UPLOAD_BYTES + 1), file.filename or "",
                                    manufacturer, echo_time_ms)
        finally:
            file.file.close()
    detection.ensure_ready()
    return StreamingResponse(detection.stream(scan), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no"})


@app.post("/v1/datasets", status_code=201, tags=["datasets"])
def create_dataset(body: NewDataset, ws: str = Depends(workspace), idempotency_key: Optional[str] = Header(None)):
    return idempotent(ws, "POST /v1/datasets", idempotency_key, body.model_dump(), 201,
                      lambda: services.create_dataset(ws, body.name, body.description))


@app.get("/v1/datasets", tags=["datasets"])
def list_datasets(cursor: Optional[str] = None, limit: Optional[int] = Query(None, ge=0), ws: str = Depends(workspace)):
    return services.list_datasets(ws, cursor, limit)


@app.get("/v1/datasets/{dataset_id}", tags=["datasets"])
def read_dataset(dataset_id: str, ws: str = Depends(workspace)):
    return services.read_dataset(ws, dataset_id)


@app.patch("/v1/datasets/{dataset_id}", tags=["datasets"])
def rename_dataset(dataset_id: str, body: RenameDataset, ws: str = Depends(workspace)):
    return services.rename_dataset(ws, dataset_id, body.name)


@app.delete("/v1/datasets/{dataset_id}", status_code=204, tags=["datasets"])
def delete_dataset(dataset_id: str, ws: str = Depends(workspace)):
    services.delete_dataset(ws, dataset_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- items

@app.post("/v1/datasets/{dataset_id}/items", status_code=201, tags=["scan files"])
async def upload_item(dataset_id: str, file: UploadFile = File(...), metadata_json: Optional[str] = Form(None),
                      ws: str = Depends(workspace), idempotency_key: Optional[str] = Header(None)):
    content = await file.read(config.MAX_UPLOAD_BYTES + 1)
    try:
        meta = json.loads(metadata_json) if metadata_json else {}
        if not isinstance(meta, dict):
            raise ValueError
    except ValueError:
        raise ApiError(422, "validation_error", "metadata_json must be a JSON object using ScanMetadata fields.")
    unknown = set(meta) - set(services.META_KEYS)
    if unknown:
        raise ApiError(422, "validation_error", f"Unknown metadata fields: {', '.join(sorted(unknown))}.")
    payload = content + b"|" + (metadata_json or "").encode() + b"|" + (file.filename or "").encode()
    return idempotent(ws, f"POST /v1/datasets/{dataset_id}/items", idempotency_key, payload, 201,
                      lambda: services.add_item(ws, dataset_id, content, file.filename or "upload", meta))


@app.get("/v1/datasets/{dataset_id}/items", tags=["scan files"])
def list_items(dataset_id: str, cursor: Optional[str] = None, limit: Optional[int] = Query(None, ge=0),
               eligibility: Optional[Literal["eligible", "unsupported", "metadata_missing", "duplicate",
                                             "split_conflict", "unchecked"]] = None,
               ws: str = Depends(workspace)):
    return services.list_items(ws, dataset_id, cursor, limit, eligibility)


@app.get("/v1/datasets/{dataset_id}/items/{item_id}/image", tags=["scan files"],
         responses={200: {"content": {"image/png": {}}}})
def item_image(dataset_id: str, item_id: str, size: int = Query(256, ge=64, le=512), ws: str = Depends(workspace)):
    from . import imaging
    return Response(imaging.to_png(services.item_image(ws, dataset_id, item_id), size), media_type="image/png",
                    headers={"Cache-Control": "private, max-age=3600"})


@app.get("/v1/datasets/{dataset_id}/items/{item_id}/readers", tags=["scan files"])
def item_readers(dataset_id: str, item_id: str, ws: str = Depends(workspace)):
    """What each scanner reader sees in this source slice (no edit)."""
    return dict(item_id=item_id, readers=engine.classify_source(services.item_image(ws, dataset_id, item_id)))


@app.delete("/v1/datasets/{dataset_id}/items/{item_id}", status_code=204, tags=["scan files"])
def delete_item(dataset_id: str, item_id: str, ws: str = Depends(workspace)):
    services.delete_item(ws, dataset_id, item_id)
    return Response(status_code=204)


# ---------------------------------------------------------------- validation

@app.post("/v1/datasets/{dataset_id}/validations", status_code=201, tags=["validation"])
def validate(dataset_id: str, ws: str = Depends(workspace)):
    return services.validate(ws, dataset_id)


@app.get("/v1/validations/{validation_id}", tags=["validation"])
def read_validation(validation_id: str, ws: str = Depends(workspace)):
    return services.read_validation(ws, validation_id)


# ---------------------------------------------------------------- plans

@app.post("/v1/datasets/{dataset_id}/plans", status_code=201, tags=["plans"])
def create_plan(dataset_id: str, body: NewPlan, ws: str = Depends(workspace), idempotency_key: Optional[str] = Header(None)):
    return idempotent(ws, f"POST /v1/datasets/{dataset_id}/plans", idempotency_key, body.model_dump(), 201,
                      lambda: services.create_plan(ws, dataset_id, body.model_dump()))


@app.get("/v1/plans/{plan_id}", tags=["plans"])
def read_plan(plan_id: str, ws: str = Depends(workspace)):
    return services.read_plan(ws, plan_id)


@app.get("/v1/plans/{plan_id}/items", tags=["plans"])
def plan_items(plan_id: str, cursor: Optional[str] = None, limit: Optional[int] = Query(None, ge=0),
               action: Optional[Literal["edit", "keep_original", "pass_through", "exclude", "skip"]] = None,
               ws: str = Depends(workspace)):
    return services.list_plan_items(ws, plan_id, cursor, limit, action)


# ---------------------------------------------------------------- jobs

@app.post("/v1/jobs", status_code=202, tags=["jobs"])
def create_job(body: NewJob, request: Request, ws: str = Depends(workspace), idempotency_key: Optional[str] = Header(None),
               x_mrione_client: Optional[str] = Header(None)):
    source = (x_mrione_client or "http")[:40]
    return idempotent(ws, "POST /v1/jobs", idempotency_key, body.model_dump(), 202,
                      lambda: services.create_job(ws, body.model_dump(), source=source))


@app.get("/v1/jobs", tags=["jobs"])
def list_jobs(cursor: Optional[str] = None, limit: Optional[int] = Query(None, ge=0), dataset_id: Optional[str] = None,
              status: Optional[Literal["queued", "running", "cancelling", "succeeded", "partial", "failed", "cancelled"]] = None,
              ws: str = Depends(workspace)):
    return services.list_jobs(ws, cursor, limit, dataset_id, status)


@app.get("/v1/jobs/{job_id}", tags=["jobs"])
def read_job(job_id: str, ws: str = Depends(workspace)):
    return services.read_job(ws, job_id)


@app.get("/v1/jobs/{job_id}/items", tags=["jobs"])
def job_items(job_id: str, cursor: Optional[str] = None, limit: Optional[int] = Query(None, ge=0),
              status: Optional[Literal["queued", "running", "edited", "passed_through", "skipped", "failed", "cancelled"]] = None,
              ws: str = Depends(workspace)):
    return services.list_job_items(ws, job_id, cursor, limit, status)


@app.get("/v1/jobs/{job_id}/items/{item_id}/artifacts/{kind}", tags=["jobs"],
         responses={200: {"content": {"image/png": {}, "application/octet-stream": {}}}})
def job_artefact(job_id: str, item_id: str,
                 kind: Literal["original_png", "edited_png", "difference_png", "original_npy", "edited_npy"],
                 ws: str = Depends(workspace)):
    data, media = services.artefact(ws, job_id, item_id, kind)
    headers = {"Cache-Control": "private, max-age=3600"}
    if media != "image/png":
        headers["Content-Disposition"] = f'attachment; filename="{item_id}_{kind}.npy"'
    return Response(data, media_type=media, headers=headers)


@app.post("/v1/jobs/{job_id}/cancel", status_code=202, tags=["jobs"])
def cancel_job(job_id: str, ws: str = Depends(workspace)):
    return services.cancel_job(ws, job_id)


@app.post("/v1/jobs/{job_id}/retry", status_code=202, tags=["jobs"])
def retry_job(job_id: str, ws: str = Depends(workspace), idempotency_key: Optional[str] = Header(None)):
    return idempotent(ws, f"POST /v1/jobs/{job_id}/retry", idempotency_key, {}, 202, lambda: services.retry_job(ws, job_id))


# ---------------------------------------------------------------- exports

@app.post("/v1/jobs/{job_id}/exports", status_code=202, tags=["exports"])
def create_export(job_id: str, body: NewExport = NewExport(), ws: str = Depends(workspace),
                  idempotency_key: Optional[str] = Header(None)):
    return idempotent(ws, f"POST /v1/jobs/{job_id}/exports", idempotency_key, body.model_dump(), 202,
                      lambda: exports.create_export(ws, job_id, body.model_dump()))


@app.get("/v1/jobs/{job_id}/exports", tags=["exports"])
def list_job_exports(job_id: str, ws: str = Depends(workspace)):
    with db.connect() as con:
        services.get_job(con, ws, job_id)
        rows = db.all_(con, "SELECT * FROM exports WHERE job_id=? ORDER BY created_at DESC", job_id)
    return dict(items=[exports.export_out(e) for e in rows if e["options"].get("format_version") == exports.FORMAT_VERSION])


@app.get("/v1/exports/{export_id}", tags=["exports"])
def read_export(export_id: str, ws: str = Depends(workspace)):
    return exports.read_export(ws, export_id)


@app.get("/v1/exports/{export_id}/download", tags=["exports"], responses={200: {"content": {"application/zip": {}}}})
def download_export(export_id: str, ws: str = Depends(workspace)):
    path, name = exports.export_file(ws, export_id)
    return FileResponse(path, media_type="application/zip", filename=name)
