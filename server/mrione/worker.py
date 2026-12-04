"""Job worker. Run with: python -m mrione.worker

- Claims the oldest queued job (or reclaims a running job whose worker stopped heartbeating).
- Processes items in order and writes each outcome as soon as it finishes; outputs are written
  atomically, so a crash leaves completed outputs in place.
- Checks for cancellation between items (or between GPU chunks).
- On restart, items left in "running" go back to "queued" and the job resumes.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import os
import signal
import socket
import threading
import time
import urllib.request

import numpy as np

from . import config, db, engine, imaging, replay

log = logging.getLogger("mrione.worker")
WORKER_ID = f"{socket.gethostname()}-{os.getpid()}"
STOP = threading.Event()
GPU_CHUNK = 8


def heartbeat(job_id: str | None = None, info: dict | None = None) -> None:
    with db.tx() as con:
        con.execute("INSERT INTO worker_status VALUES (?,?,?,?) ON CONFLICT(worker_id) DO UPDATE SET "
                    "heartbeat_at=excluded.heartbeat_at, backend=excluded.backend, info=excluded.info",
                    (WORKER_ID, db.now(), "modal+cpu" if config.MODAL_URL else "cpu", db.dumps(info or {})))
        if job_id:
            con.execute("UPDATE jobs SET heartbeat_at=? WHERE id=?", (db.now(), job_id))


def claim() -> dict | None:
    stale = time.time() - config.WORKER_STALE_SECONDS
    with db.tx() as con:
        # Reclaim interrupted work first.
        for j in db.all_(con, "SELECT * FROM jobs WHERE status IN ('running','cancelling') ORDER BY created_at"):
            hb = j["heartbeat_at"]
            if hb is None or _epoch(hb) < stale:
                con.execute("UPDATE job_items SET status='queued', started_at=NULL WHERE job_id=? AND status='running'", (j["id"],))
                con.execute("UPDATE jobs SET worker_id=?, heartbeat_at=? WHERE id=?", (WORKER_ID, db.now(), j["id"]))
                log.info("reclaimed interrupted job %s", j["id"])
                return db.one(con, "SELECT * FROM jobs WHERE id=?", j["id"])
        j = db.one(con, "SELECT * FROM jobs WHERE status='queued' ORDER BY created_at LIMIT 1")
        if not j:
            return None
        con.execute("UPDATE jobs SET status='running', worker_id=?, heartbeat_at=?, started_at=COALESCE(started_at, ?) "
                    "WHERE id=?", (WORKER_ID, db.now(), db.now(), j["id"]))
        return db.one(con, "SELECT * FROM jobs WHERE id=?", j["id"])


def _epoch(s: str) -> float:
    from datetime import datetime, timezone
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc).timestamp()


def cancel_requested(job_id: str) -> bool:
    with db.connect() as con:
        return bool(con.execute("SELECT cancel_requested FROM jobs WHERE id=?", (job_id,)).fetchone()[0])


def _finish_item(job_id: str, ji: dict, status: str, *, edited=None, source=None, target=None, reason=None,
                 used_replay=False, started=None) -> None:
    artefacts, verdicts, metrics = [], [], None
    if edited is not None:
        imaging.atomic_save_npy(config.DATA_DIR / "outputs" / job_id / f"{ji['id']}.npy", edited)
        artefacts = ["original_png", "edited_png", "difference_png", "original_npy", "edited_npy"]
        verdicts = engine.verdicts(source, edited, target)
        metrics = engine.metrics(source, edited)
    elif status == "passed_through":
        artefacts = ["original_png", "original_npy"]
    elapsed = round(time.time() - started, 2) if started else None
    with db.tx() as con:
        con.execute("UPDATE job_items SET status=?, artefacts=?, reader_verdicts=?, metrics=?, reason=COALESCE(?, reason), "
                    "replay=?, finished_at=?, elapsed_s=? WHERE id=?",
                    (status, db.dumps(artefacts), db.dumps(verdicts), db.dumps(metrics) if metrics else None, reason,
                     int(used_replay), db.now(), elapsed, ji["id"]))
        con.execute("UPDATE jobs SET heartbeat_at=? WHERE id=?", (db.now(), job_id))


def _modal_edit(images, sources, target, preset_id, seeds) -> list[np.ndarray]:
    def enc(a):
        buf = io.BytesIO()
        np.save(buf, a.astype(np.float32), allow_pickle=False)
        return base64.b64encode(buf.getvalue()).decode()

    body = json.dumps(dict(images=[enc(a) for a in images], sources=sources, target=target, preset_id=preset_id,
                           seeds=[int(s) for s in seeds], model_version=engine.model_version())).encode()
    req = urllib.request.Request(config.MODAL_URL, data=body, method="POST",
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {config.MODAL_SECRET}"})
    with urllib.request.urlopen(req, timeout=900) as r:
        out = json.loads(r.read())
    if out.get("model_version") != engine.model_version():
        raise RuntimeError(f"GPU worker model {out.get('model_version')} does not match {engine.model_version()}")
    return [np.load(io.BytesIO(base64.b64decode(s)), allow_pickle=False).astype(np.float32) for s in out["edited"]]


def run_job(job: dict) -> None:
    job_id = job["id"]
    with db.connect() as con:
        plan = db.one(con, "SELECT * FROM plans WHERE id=?", job["plan_id"])
        items = db.all_(con, "SELECT ji.*, i.image_path, i.sha256 FROM job_items ji JOIN items i ON i.id=ji.source_item_id "
                             "WHERE ji.job_id=? AND ji.status='queued' ORDER BY ji.seq", job_id)
    cfg = plan["configuration"]
    target, preset_id = cfg["target"], cfg["preset_id"]
    if job["model_version"] != engine.model_version() or preset_id not in engine.PRESETS or set(target) != {"field_strength_t"}:
        for item in items:
            _finish_item(job_id, item, "failed", reason="retired_edit_recipe")
        finalise(job_id, cancelled=False)
        return
    log.info("job %s: %d queued items, backend %s", job_id, len(items), job["backend"])
    cancelled = False
    pending_gpu: list[dict] = []

    def flush_gpu():
        nonlocal pending_gpu
        if not pending_gpu:
            return
        chunk, pending_gpu = pending_gpu, []
        started = time.time()
        srcs = [imaging.load_npy(config.DATA_DIR / ji["image_path"]) for ji in chunk]
        try:
            outs = _modal_edit(srcs, [ji["source"] for ji in chunk], target, preset_id, [ji["seed"] for ji in chunk])
        except Exception as e:  # GPU worker down: fall back to CPU for this chunk
            log.warning("GPU worker failed (%s); running chunk on CPU", e)
            outs = None
        for k, ji in enumerate(chunk):
            try:
                edited = outs[k] if outs else engine.edit_batch([srcs[k]], [ji["source"]], target, preset_id, [ji["seed"]])[0]
                replay.cache_save(ji["sha256"], target, preset_id, ji["seed"], edited)
                _finish_item(job_id, ji, "edited", edited=edited, source=srcs[k], target=target, started=started)
            except Exception as e:
                log.exception("item %s failed", ji["id"])
                _finish_item(job_id, ji, "failed", reason=f"edit_failed: {type(e).__name__}", started=started)

    for ji in items:
        if STOP.is_set():
            flush_gpu()
            return  # leave the rest queued; the next worker resumes
        if cancel_requested(job_id):
            cancelled = True
            break
        heartbeat(job_id)
        with db.tx() as con:
            con.execute("UPDATE job_items SET status='running', started_at=? WHERE id=?", (db.now(), ji["id"]))
        started = time.time()
        if not ji["synthetic"]:
            _finish_item(job_id, ji, "passed_through", started=started)
            continue
        try:
            source = imaging.load_npy(config.DATA_DIR / ji["image_path"])
            saved = replay.load(ji["sha256"], target, preset_id, ji["seed"])
            if saved is not None:
                _finish_item(job_id, ji, "edited", edited=saved, source=source, target=target, used_replay=True, started=started)
                continue
            cached = replay.cache_load(ji["sha256"], target, preset_id, ji["seed"])
            if cached is not None:
                _finish_item(job_id, ji, "edited", edited=cached, source=source, target=target, started=started)
                continue
            if job["backend"] == "modal":
                pending_gpu.append(ji)
                if len(pending_gpu) >= GPU_CHUNK:
                    flush_gpu()
                continue
            edited = engine.edit_batch([source], [ji["source"]], target, preset_id, [ji["seed"]])[0]
            replay.cache_save(ji["sha256"], target, preset_id, ji["seed"], edited)
            _finish_item(job_id, ji, "edited", edited=edited, source=source, target=target, started=started)
        except Exception as e:
            log.exception("item %s failed", ji["id"])
            _finish_item(job_id, ji, "failed", reason=f"edit_failed: {type(e).__name__}", started=started)
    flush_gpu()
    if cancel_requested(job_id):
        cancelled = True
    finalise(job_id, cancelled)


def finalise(job_id: str, cancelled: bool) -> None:
    with db.tx() as con:
        if cancelled:
            con.execute("UPDATE job_items SET status='cancelled', reason='cancelled_by_request' "
                        "WHERE job_id=? AND status IN ('queued','running')", (job_id,))
        c = dict(con.execute("SELECT status, COUNT(*) FROM job_items WHERE job_id=? GROUP BY status", (job_id,)).fetchall())
        edited, failed = c.get("edited", 0), c.get("failed", 0)
        usable = edited + c.get("passed_through", 0)
        if cancelled:
            status = "cancelled"
        elif failed == 0:
            status = "succeeded"
        elif edited > 0:
            status = "partial"
        else:
            status = "failed"
        synth = con.execute("SELECT COUNT(*), SUM(replay) FROM job_items WHERE job_id=? AND status='edited'", (job_id,)).fetchone()
        replay_flag = int(bool(synth[0]) and synth[1] == synth[0])
        con.execute("UPDATE jobs SET status=?, finished_at=?, replay=?, error=? WHERE id=?",
                    (status, db.now(), replay_flag,
                     None if status != "failed" else f"{failed} item(s) failed; usable outputs: {usable}", job_id))
    log.info("job %s finished: %s %s", job_id, status, c)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    db.init()
    signal.signal(signal.SIGTERM, lambda *_: STOP.set())
    signal.signal(signal.SIGINT, lambda *_: STOP.set())
    log.info("worker %s started (modal: %s)", WORKER_ID, bool(config.MODAL_URL))
    last_cleanup = 0.0
    while not STOP.is_set():
        heartbeat()
        try:
            job = claim()
        except Exception:
            log.exception("claim failed")
            job = None
        if job:
            try:
                run_job(job)
            except Exception as e:
                log.exception("job %s crashed", job["id"])
                with db.tx() as con:
                    con.execute("UPDATE jobs SET error=? WHERE id=?", (f"worker error: {type(e).__name__}", job["id"]))
                    con.execute("UPDATE job_items SET status='failed', reason='worker_error' "
                                "WHERE job_id=? AND status IN ('queued','running')", (job["id"],))
                finalise(job["id"], False)
            continue
        if time.time() - last_cleanup > 3600:
            from . import services
            removed = services.cleanup_public()
            if removed:
                log.info("retention: removed %d old public datasets", removed)
            last_cleanup = time.time()
        STOP.wait(config.WORKER_POLL_SECONDS)


if __name__ == "__main__":
    main()
