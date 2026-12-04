"""Export ZIPs: images, previews, manifest and a per-item record linking every copy to its source."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import logging
import threading
import zipfile

from . import config, db, engine, imaging, services
from .errors import ApiError

log = logging.getLogger("mrione.exports")
FORMAT_VERSION = 2

README = """MRI-one export
==============

images/     Lossless float32 arrays (.npy, 128x128, values in [0, 1]) for training.
previews/   Optional PNGs for review (not for training).
items.csv   One row per source file: stable output id, source id, patient code and split, source and
            requested scanner setting, real/synthetic flag, status, reason, seed and image checks.
manifest.json  Dataset revision, job and plan ids, model and preprocessing versions, requested target,
            seed rule, real versus synthetic counts.
reader_verdicts.json  Original field-strength predictor probabilities for every edited copy.

Synthetic images are research outputs of a diffusion editor. They are not acquired scans and are not for
diagnosis. Keep originals and their edited copies in the same patient split. Check any downstream claim
on real, labelled hold-out scans.
"""


def export_out(e: dict) -> dict:
    return dict(id=e["id"], job_id=e["job_id"], status=e["status"], byte_count=e["byte_count"], sha256=e["sha256"],
                options=e["options"], error=e["error"], created_at=e["created_at"], finished_at=e["finished_at"])


def create_export(ws: str, job_id: str, options: dict) -> dict:
    include_previews = bool(options.get("include_previews", True))
    allow_partial = bool(options.get("allow_partial", False))
    with db.tx() as con:
        j = services.get_job(con, ws, job_id)
        if j["status"] not in services.TERMINAL:
            raise ApiError(409, "active_job_conflict", "The job has not finished yet. Export it when it is done.")
        c = services.job_counts(con, job_id)
        usable = c["edited"] + c["passed_through"]
        if usable == 0:
            raise ApiError(409, "nothing_to_export", "This job has no usable outputs to export.")
        if j["status"] in ("partial", "cancelled", "failed") and not allow_partial:
            raise ApiError(409, "partial_export_requires_choice",
                           f"The job ended as {j['status']}. Set allow_partial to export the {usable} usable outputs.",
                           dict(status=j["status"], usable=usable))
        e = dict(id=db.new_id("exp"), job_id=job_id, status="queued",
                 options=db.dumps(dict(include_previews=include_previews, allow_partial=allow_partial, format_version=FORMAT_VERSION)),
                 byte_count=None, sha256=None, path=None, error=None, created_at=db.now(), finished_at=None)
        con.execute("INSERT INTO exports VALUES (:id,:job_id,:status,:options,:byte_count,:sha256,:path,:error,"
                    ":created_at,:finished_at)", e)
    threading.Thread(target=build, args=(e["id"],), daemon=True).start()
    return read_export(ws, e["id"])


def read_export(ws: str, export_id: str) -> dict:
    with db.connect() as con:
        e = db.one(con, "SELECT * FROM exports WHERE id=?", export_id)
        if not e:
            raise ApiError(404, "not_found", "Export not found.")
        services.get_job(con, ws, e["job_id"])
        return export_out(e)


def export_file(ws: str, export_id: str):
    with db.connect() as con:
        e = db.one(con, "SELECT * FROM exports WHERE id=?", export_id)
        if not e:
            raise ApiError(404, "not_found", "Export not found.")
        j = services.get_job(con, ws, e["job_id"])
    if e["status"] != "ready":
        raise ApiError(409, "not_ready", f"The export is {e['status']}. Poll its status and download when ready.")
    if e["options"].get("format_version") != FORMAT_VERSION:
        raise ApiError(409, "export_outdated", "Create a new ZIP to download the current export format.")
    return config.DATA_DIR / e["path"], f"mri-one_{j['dataset_id']}_{j['id']}.zip"


def build(export_id: str) -> None:
    with db.tx() as con:
        con.execute("UPDATE exports SET status='building' WHERE id=?", (export_id,))
    try:
        _build(export_id)
    except Exception as ex:
        log.exception("export %s failed", export_id)
        with db.tx() as con:
            con.execute("UPDATE exports SET status='failed', error=?, finished_at=? WHERE id=?",
                        (f"{type(ex).__name__}: {ex}", db.now(), export_id))


def _build(export_id: str) -> None:
    with db.connect() as con:
        e = db.one(con, "SELECT * FROM exports WHERE id=?", export_id)
        j = db.one(con, "SELECT * FROM jobs WHERE id=?", e["job_id"])
        p = db.one(con, "SELECT * FROM plans WHERE id=?", j["plan_id"])
        d = db.one(con, "SELECT * FROM datasets WHERE id=?", j["dataset_id"])
        rows = db.all_(con, "SELECT ji.*, i.filename, i.image_path, i.metadata AS item_meta, i.sha256 FROM job_items ji "
                            "JOIN items i ON i.id=ji.source_item_id WHERE ji.job_id=? ORDER BY ji.seq", j["id"])
        counts = services.job_counts(con, j["id"])
    cfg = p["configuration"]
    recipe, target = cfg["recipe"], cfg["target"]
    tcode = services.target_code(target)
    include_previews = e["options"]["include_previews"]
    buf = io.BytesIO()
    records, verdicts = [], {}
    real = synthetic = 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for r in rows:
            m = r["source"]
            src_img = None
            base = dict(source_item_id=r["source_item_id"], source_filename=r["filename"], source_sha256=r["sha256"],
                        patient_key=m.get("patient_key", ""), split=m.get("split", "unspecified"),
                        source_manufacturer=m.get("manufacturer", ""), source_field_strength_t=m.get("field_strength_t", ""),
                        echo_time_ms=m.get("echo_time_ms", ""), requested_setting=services.describe_target(target))
            # Real originals: in augment, every usable eligible original; in harmonise, already-matching scans.
            keep_real = r["status"] == "passed_through" or (recipe == "augment" and r["status"] == "edited")
            if keep_real:
                src_img = imaging.load_npy(config.DATA_DIR / r["image_path"])
                oid = f"src_{r['source_item_id']}"
                z.writestr(f"images/{oid}.npy", imaging.npy_bytes(src_img))
                if include_previews:
                    z.writestr(f"previews/{oid}.png", imaging.to_png(src_img, 256))
                records.append(dict(output_id=oid, **base, synthetic=False, status="original_kept" if r["status"] == "edited"
                                    else r["status"], reason=r["reason"] or "", seed="", ssim="", mean_abs_change="",
                                    predictor_hit="", image_file=f"images/{oid}.npy"))
                real += 1
            if r["status"] == "edited":
                if src_img is None:
                    src_img = imaging.load_npy(config.DATA_DIR / r["image_path"])
                edited = imaging.load_npy(config.DATA_DIR / "outputs" / j["id"] / f"{r['id']}.npy")
                oid = f"syn_{r['source_item_id']}_{tcode}"
                z.writestr(f"images/{oid}.npy", imaging.npy_bytes(edited))
                if include_previews:
                    z.writestr(f"previews/{oid}.png", imaging.to_png(edited, 256))
                    z.writestr(f"previews/{oid}_difference.png", imaging.diff_png(src_img, edited, 256))
                mt = r["metrics"] or {}
                scores = engine.original_verdicts(r["reader_verdicts"])
                records.append(dict(output_id=oid, **base, synthetic=True, status="edited", reason="replay" if r["replay"] else "",
                                    seed=r["seed"], ssim=mt.get("ssim", ""), mean_abs_change=mt.get("mean_abs_change", ""),
                                    predictor_hit=scores[0]["agrees"] if scores else "",
                                    image_file=f"images/{oid}.npy"))
                verdicts[oid] = scores
                synthetic += 1
            if r["status"] in ("skipped", "failed", "cancelled"):
                records.append(dict(output_id="", **base, synthetic=False, status=r["status"], reason=r["reason"] or "",
                                    seed=r["seed"] or "", ssim="", mean_abs_change="", predictor_hit="",
                                    image_file=""))
        fields = list(records[0].keys()) if records else ["output_id"]
        sio = io.StringIO()
        w = csv.DictWriter(sio, fieldnames=fields)
        w.writeheader()
        w.writerows(records)
        z.writestr("items.csv", sio.getvalue())
        z.writestr("reader_verdicts.json", json.dumps(dict(readers=[engine.PREDICTOR], verdicts=verdicts), indent=1))
        preset = engine.PRESETS.get(cfg["preset_id"], engine.DETECTION_PRESET)
        manifest = dict(
            product="MRI-one", api_version=config.API_VERSION, export_id=e["id"], created_at=db.now(),
            dataset=dict(id=d["id"], name=d["name"], revision=p["dataset_revision"]),
            validation_id=p["validation_id"], plan_id=p["id"], job_id=j["id"], retry_of=j["retry_of"],
            job_status=j["status"], partial_export=j["status"] != "succeeded",
            recipe=recipe, requested_target=target, preset=dict(id=cfg["preset_id"], **preset),
            model_version=j["model_version"], preprocessing_version=engine.PREPROCESSING_VERSION,
            seed_rule=f"per-item seed = plan seed ({cfg['seed']}) + item sequence number in the dataset",
            echo_time="kept at each source value", max_edits=cfg.get("max_edits"),
            replay=bool(j["replay"]), replay_items=sum(1 for r in rows if r["replay"]),
            counts=dict(real_images=real, synthetic_images=synthetic, job=counts),
            readers=[engine.PREDICTOR["id"]],
            note="Synthetic images are research outputs, not acquired scans, and not for diagnosis.")
        z.writestr("manifest.json", json.dumps(manifest, indent=1))
        z.writestr("README.txt", README)
    data = buf.getvalue()
    rel = f"exports/{export_id}.zip"
    imaging.atomic_write(config.DATA_DIR / rel, data)
    with db.tx() as con:
        con.execute("UPDATE exports SET status='ready', byte_count=?, sha256=?, path=?, finished_at=? WHERE id=?",
                    (len(data), hashlib.sha256(data).hexdigest(), rel, db.now(), export_id))
