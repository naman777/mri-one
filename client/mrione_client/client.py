"""Python client for the MRI-one research service.

    from mrione_client import Client
    mr = Client.from_env()            # MRIONE_URL and MRIONE_TOKEN
    ds = mr.create_dataset(name="Breast MRI training")
    mr.add_files(ds.id, "./training-scans", csv="scans.csv")
    check = mr.validate(ds.id)
    plan = mr.plan(ds.id, validation_id=check.id, recipe="augment", target={"field_strength_t": 3.0})
    job = mr.start_job(plan.id, mode="batch")
    mr.wait_for_job(job.id)
    mr.export(job.id, "./mri-one-dataset.zip")
"""
from __future__ import annotations

import csv as _csv
import hashlib
import io
import json
import os
import sys
import time
from pathlib import Path
from typing import Any, Iterable

import requests

IMAGE_SUFFIXES = (".dcm", ".dicom", ".png", ".npy")
TERMINAL = ("succeeded", "partial", "failed", "cancelled")
META_KEYS = ("sequence", "manufacturer", "field_strength_t", "echo_time_ms", "patient_key", "split")


class MRIoneError(Exception):
    """A typed service error: `code` is stable, `message` is plain language."""

    def __init__(self, status: int, code: str, message: str, details: dict | None = None, trace_id: str | None = None):
        super().__init__(f"{code}: {message}")
        self.status, self.code, self.message, self.details, self.trace_id = status, code, message, details or {}, trace_id


class Obj(dict):
    """A dict with attribute access (`job.id`, `job.counts`)."""

    def __getattr__(self, k):
        try:
            v = self[k]
        except KeyError:
            raise AttributeError(k) from None
        return Obj(v) if isinstance(v, dict) and not isinstance(v, Obj) else v

    def __repr__(self):
        keys = ", ".join(f"{k}={self[k]!r}" for k in list(self)[:6])
        return f"Obj({keys}{', …' if len(self) > 6 else ''})"


class Client:
    def __init__(self, url: str, token: str, timeout: float = 120, client_name: str = "python"):
        self.url = url.rstrip("/")
        self.session = requests.Session()
        self.session.headers.update({"Authorization": f"Bearer {token}", "X-MRIone-Client": client_name,
                                     "User-Agent": "mrione-client/1.0"})
        self.timeout = timeout

    @classmethod
    def from_env(cls, **kw) -> "Client":
        url = os.environ.get("MRIONE_URL", "http://127.0.0.1:8300")
        token = os.environ.get("MRIONE_TOKEN")
        if not token:
            raise MRIoneError(401, "unauthorized", "Set MRIONE_TOKEN to your workspace token (and MRIONE_URL to the service).")
        return cls(url, token, **kw)

    # ------------------------------------------------------------ low level
    def _req(self, method: str, path: str, *, json_body=None, files=None, data=None, params=None, headers=None,
             stream=False, raw=False):
        r = self.session.request(method, f"{self.url}{path}", json=json_body, files=files, data=data, params=params,
                                 headers=headers, timeout=self.timeout, stream=stream)
        if r.status_code >= 400:
            try:
                b = r.json()
            except ValueError:
                b = {"code": "http_error", "message": r.text[:300]}
            raise MRIoneError(r.status_code, b.get("code", "error"), b.get("message", ""), b.get("details"), b.get("trace_id"))
        if raw or stream:
            return r
        if r.status_code == 204 or not r.content:
            return None
        return r.json()

    def _all(self, path: str, params: dict | None = None) -> list[Obj]:
        out, cursor = [], None
        while True:
            p = dict(params or {}, limit=500, **({"cursor": cursor} if cursor else {}))
            page = self._req("GET", path, params=p)
            out += [Obj(x) for x in page["items"]]
            cursor = page.get("next_cursor")
            if not cursor:
                return out

    # ------------------------------------------------------------ service
    def capabilities(self) -> Obj:
        return Obj(self._req("GET", "/v1/capabilities"))

    def ready(self) -> Obj:
        r = self.session.get(f"{self.url}/readyz", timeout=self.timeout)
        return Obj(r.json())

    # ------------------------------------------------------------ datasets
    def create_dataset(self, name: str, idempotency_key: str | None = None) -> Obj:
        h = {"Idempotency-Key": idempotency_key} if idempotency_key else None
        return Obj(self._req("POST", "/v1/datasets", json_body={"name": name}, headers=h))

    def datasets(self) -> list[Obj]:
        return self._all("/v1/datasets")

    def dataset(self, dataset_id: str) -> Obj:
        return Obj(self._req("GET", f"/v1/datasets/{dataset_id}"))

    def rename_dataset(self, dataset_id: str, name: str) -> Obj:
        return Obj(self._req("PATCH", f"/v1/datasets/{dataset_id}", json_body={"name": name}))

    def delete_dataset(self, dataset_id: str) -> None:
        self._req("DELETE", f"/v1/datasets/{dataset_id}")

    def items(self, dataset_id: str, eligibility: str | None = None) -> list[Obj]:
        return self._all(f"/v1/datasets/{dataset_id}/items", {"eligibility": eligibility} if eligibility else None)

    def delete_item(self, dataset_id: str, item_id: str) -> None:
        self._req("DELETE", f"/v1/datasets/{dataset_id}/items/{item_id}")

    def upload(self, dataset_id: str, path: str | Path, metadata: dict | None = None) -> Obj:
        """Upload one slice. Re-uploading the same bytes and metadata returns the same item (idempotent)."""
        path = Path(path)
        content = path.read_bytes()
        meta = {k: v for k, v in (metadata or {}).items() if k in META_KEYS and v not in (None, "")}
        key = hashlib.sha256(content + json.dumps(meta, sort_keys=True).encode() + path.name.encode()).hexdigest()
        data = {"metadata_json": json.dumps(meta)} if meta else None
        return Obj(self._req("POST", f"/v1/datasets/{dataset_id}/items", files={"file": (path.name, content)}, data=data,
                             headers={"Idempotency-Key": f"upload-{dataset_id}-{key}"}))

    @staticmethod
    def read_csv(csv_path: str | Path) -> dict[str, dict]:
        """Read a research CSV (file, patient_key, split, sequence, manufacturer, field_strength_t, echo_time_ms)."""
        rows = {}
        with open(csv_path, newline="", encoding="utf-8-sig") as f:
            for r in _csv.DictReader(f):
                r = {k.strip().lower(): (v or "").strip() for k, v in r.items() if k}
                if not r.get("file"):
                    continue
                meta = {k: r[k] for k in META_KEYS if r.get(k)}
                for k in ("field_strength_t", "echo_time_ms"):
                    if k in meta:
                        meta[k] = float(meta[k])
                rows[r["file"].replace("\\", "/")] = meta
        return rows

    def add_files(self, dataset_id: str, source: str | Path | Iterable[str | Path], csv: str | Path | None = None,
                  recursive: bool = True, progress: bool = True) -> Obj:
        """Upload a folder (or a list of files) one file at a time, joining CSV rows by relative path or filename."""
        if isinstance(source, (str, Path)) and Path(source).is_dir():
            root = Path(source)
            files = sorted(p for p in (root.rglob("*") if recursive else root.iterdir()) if p.suffix.lower() in IMAGE_SUFFIXES)
        else:
            root = None
            files = [Path(p) for p in ([source] if isinstance(source, (str, Path)) else source)]
        meta = self.read_csv(csv) if csv else {}
        added, failed = [], []
        for i, p in enumerate(files, 1):
            rel = p.relative_to(root).as_posix() if root else p.name
            m = meta.get(rel) or meta.get(p.name)
            try:
                added.append(self.upload(dataset_id, p, m))
                status = "added"
            except MRIoneError as e:
                failed.append(Obj(file=str(p), code=e.code, message=e.message))
                status = f"failed ({e.code})"
                if e.code == "limit_reached":
                    break
            if progress:
                print(f"\r[{i}/{len(files)}] {rel}: {status}".ljust(80), end="", file=sys.stderr, flush=True)
        if progress and files:
            print(file=sys.stderr)
        return Obj(added=added, failed=failed, without_csv_row=[str(p) for p in files if csv and not (meta.get(p.name) or
                   (root and meta.get(p.relative_to(root).as_posix())))])

    # ------------------------------------------------------------ validation and plans
    def validate(self, dataset_id: str) -> Obj:
        return Obj(self._req("POST", f"/v1/datasets/{dataset_id}/validations"))

    def validation(self, validation_id: str) -> Obj:
        return Obj(self._req("GET", f"/v1/validations/{validation_id}"))

    def plan(self, dataset_id: str, validation_id: str, recipe: str = "augment", target: dict | None = None,
             preset_id: str | None = None, seed: int = 42, max_edits: int | None = None) -> Obj:
        if target is not None and set(target) != {"field_strength_t"}:
            raise ValueError("Choose a field_strength_t target of 1.5 or 3.0.")
        body: dict[str, Any] = {"validation_id": validation_id, "recipe": recipe, "target": target or {"field_strength_t": 3.0},
                                "seed": seed}
        if preset_id:
            body["preset_id"] = preset_id
        if max_edits is not None:
            body["max_edits"] = max_edits
        return Obj(self._req("POST", f"/v1/datasets/{dataset_id}/plans", json_body=body))

    def get_plan(self, plan_id: str) -> Obj:
        return Obj(self._req("GET", f"/v1/plans/{plan_id}"))

    def plan_items(self, plan_id: str, action: str | None = None) -> list[Obj]:
        return self._all(f"/v1/plans/{plan_id}/items", {"action": action} if action else None)

    # ------------------------------------------------------------ jobs
    def start_job(self, plan_id: str, mode: str = "batch", item_id: str | None = None, idempotency_key: str | None = None) -> Obj:
        """Queue a job. The default key makes a repeated submission of the same plan and mode return the same job."""
        body = {"plan_id": plan_id, "mode": mode, **({"item_id": item_id} if item_id else {})}
        key = idempotency_key or f"{mode}-{plan_id}-{item_id or 'all'}"
        return Obj(self._req("POST", "/v1/jobs", json_body=body, headers={"Idempotency-Key": key}))

    def job(self, job_id: str) -> Obj:
        return Obj(self._req("GET", f"/v1/jobs/{job_id}"))

    def jobs(self, dataset_id: str | None = None, status: str | None = None) -> list[Obj]:
        return self._all("/v1/jobs", {k: v for k, v in {"dataset_id": dataset_id, "status": status}.items() if v})

    def job_items(self, job_id: str, status: str | None = None) -> list[Obj]:
        return self._all(f"/v1/jobs/{job_id}/items", {"status": status} if status else None)

    def wait_for_job(self, job_id: str, poll: float = 3.0, timeout: float | None = None, progress: bool = True) -> Obj:
        start = time.time()
        while True:
            j = self.job(job_id)
            c = j["counts"]
            if progress:
                print(f"\r{job_id} {j['status']}: {c['done']}/{c['total']} done · {c['edited']} edited · "
                      f"{c['failed']} failed".ljust(80), end="", file=sys.stderr, flush=True)
            if j["status"] in TERMINAL:
                if progress:
                    print(file=sys.stderr)
                return j
            if timeout and time.time() - start > timeout:
                raise TimeoutError(f"{job_id} still {j['status']} after {timeout} s")
            time.sleep(poll)

    def cancel(self, job_id: str) -> Obj:
        return Obj(self._req("POST", f"/v1/jobs/{job_id}/cancel"))

    def retry(self, job_id: str) -> Obj:
        return Obj(self._req("POST", f"/v1/jobs/{job_id}/retry", headers={"Idempotency-Key": f"retry-{job_id}"}))

    def artifact(self, job_id: str, item_id: str, kind: str = "edited_npy") -> bytes:
        return self._req("GET", f"/v1/jobs/{job_id}/items/{item_id}/artifacts/{kind}", raw=True).content

    def load_array(self, job_id: str, item_id: str, kind: str = "edited_npy"):
        """Return an edited (or original) slice as a 128x128 float32 numpy array in [0, 1]."""
        import numpy as np
        return np.load(io.BytesIO(self.artifact(job_id, item_id, kind)), allow_pickle=False)

    # ------------------------------------------------------------ exports
    def export(self, job_id: str, out_path: str | Path, include_previews: bool = True, allow_partial: bool = False,
               poll: float = 1.5) -> Path:
        e = self._req("POST", f"/v1/jobs/{job_id}/exports", json_body={"include_previews": include_previews,
                                                                       "allow_partial": allow_partial})
        while e["status"] not in ("ready", "failed"):
            time.sleep(poll)
            e = self._req("GET", f"/v1/exports/{e['id']}")
        if e["status"] == "failed":
            raise MRIoneError(500, "export_failed", e.get("error") or "Export failed.")
        r = self._req("GET", f"/v1/exports/{e['id']}/download", stream=True)
        out = Path(out_path)
        h = hashlib.sha256()
        with open(out, "wb") as f:
            for chunk in r.iter_content(1 << 16):
                f.write(chunk)
                h.update(chunk)
        if e.get("sha256") and h.hexdigest() != e["sha256"]:
            raise MRIoneError(500, "checksum_mismatch", "The downloaded ZIP does not match the export checksum.")
        return out
