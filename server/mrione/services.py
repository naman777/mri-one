"""Dataset, validation, plan, job and export logic. The HTTP layer (api.py) is thin on top of this."""
from __future__ import annotations

import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from . import config, db, engine, imaging, replay
from .errors import ApiError

TERMINAL = ("succeeded", "partial", "failed", "cancelled")
ACTIVE = ("queued", "running", "cancelling")
SPLITS = ("train", "validation", "test", "unspecified")
META_KEYS = ("sequence", "manufacturer", "field_strength_t", "echo_time_ms", "patient_key", "split")


# ---------------------------------------------------------------- helpers

def _page(rows: list[dict], cursor: str | None, limit: int | None, fmt) -> dict:
    start = int(cursor) if cursor and cursor.isdigit() else 0
    limit = max(1, min(int(limit or 100), 500))
    chunk = rows[start:start + limit]
    out = {"items": [fmt(r) for r in chunk]}
    if start + limit < len(rows):
        out["next_cursor"] = str(start + limit)
    return out


def target_code(target: dict) -> str:
    if "manufacturer" in target:
        return target["manufacturer"].lower()
    return f"{float(target['field_strength_t']):.1f}t".replace(".", "p")


def describe_target(target: dict) -> str:
    if "manufacturer" in target:
        return target["manufacturer"]
    return f"{float(target['field_strength_t']):.1f} T"


def normalise_target(target) -> dict:
    if not isinstance(target, dict) or len(target) != 1:
        raise ApiError(422, "validation_error", "Choose exactly one target setting: field_strength_t or manufacturer.")
    if "field_strength_t" in target:
        try:
            v = float(target["field_strength_t"])
        except (TypeError, ValueError):
            v = -1
        if v not in engine.FIELD_STRENGTHS:
            raise ApiError(422, "validation_error", "field_strength_t must be 1.5 or 3.0.")
        return {"field_strength_t": v}
    if "manufacturer" in target:
        if target["manufacturer"] not in engine.MANUFACTURERS:
            raise ApiError(422, "validation_error", "manufacturer must be GE or Siemens.")
        return {"manufacturer": target["manufacturer"]}
    raise ApiError(422, "validation_error", "Target must set field_strength_t or manufacturer.")


def matches_target(meta: dict, target: dict) -> bool:
    if "manufacturer" in target:
        return meta.get("manufacturer") == target["manufacturer"]
    return float(meta.get("field_strength_t", -1)) == float(target["field_strength_t"])


def clean_metadata(raw: dict | None) -> dict:
    """Keep known ScanMetadata keys and normalise their values."""
    raw = raw or {}
    out = {}
    if raw.get("sequence") not in (None, ""):
        out["sequence"] = imaging.normalise_sequence(raw["sequence"])
    if raw.get("manufacturer") not in (None, ""):
        out["manufacturer"] = imaging.normalise_manufacturer(raw["manufacturer"])
    if raw.get("field_strength_t") not in (None, ""):
        out["field_strength_t"] = imaging.normalise_field(raw["field_strength_t"])
    if raw.get("echo_time_ms") not in (None, ""):
        try:
            out["echo_time_ms"] = float(raw["echo_time_ms"])
        except (TypeError, ValueError):
            raise ApiError(422, "validation_error", "echo_time_ms must be a number.")
    if raw.get("patient_key") not in (None, ""):
        out["patient_key"] = str(raw["patient_key"]).strip()[:120]
    split = raw.get("split")
    if split not in (None, ""):
        split = str(split).strip().lower()
        split = {"val": "validation", "valid": "validation"}.get(split, split)
        if split not in SPLITS:
            raise ApiError(422, "validation_error", "split must be train, validation, test or unspecified.")
        out["split"] = split
    return out


# ---------------------------------------------------------------- datasets

def dataset_out(con, d: dict) -> dict:
    n = con.execute("SELECT COUNT(*) FROM items WHERE dataset_id=?", (d["id"],)).fetchone()[0]
    pk = con.execute("SELECT COUNT(DISTINCT json_extract(metadata,'$.patient_key')) FROM items WHERE dataset_id=?",
                     (d["id"],)).fetchone()[0]
    last_val = db.one(con, "SELECT id, dataset_revision FROM validations WHERE dataset_id=? ORDER BY created_at DESC LIMIT 1", d["id"])
    return dict(id=d["id"], name=d["name"], revision=d["revision"], created_at=d["created_at"],
                updated_at=d["updated_at"], item_count=n, patient_count=pk, sample=bool(d["sample"]),
                description=d.get("description"),
                latest_validation_id=last_val["id"] if last_val else None,
                validation_current=bool(last_val and last_val["dataset_revision"] == d["revision"]))


def get_dataset(con, ws: str, dataset_id: str) -> dict:
    d = db.one(con, "SELECT * FROM datasets WHERE id=? AND workspace=?", dataset_id, ws)
    if not d:
        raise ApiError(404, "not_found", "Dataset not found in this workspace.")
    return d


def create_dataset(ws: str, name: str, description: str | None = None, sample: bool = False) -> dict:
    name = (name or "").strip()
    if not name or len(name) > 120:
        raise ApiError(422, "validation_error", "Give the dataset a name of 1–120 characters.")
    with db.tx() as con:
        n = con.execute("SELECT COUNT(*) FROM datasets WHERE workspace=?", (ws,)).fetchone()[0]
        if n >= config.MAX_DATASETS and not sample:
            raise ApiError(429, "limit_reached", f"This workspace already has {n} datasets. Delete one first.")
        t = db.now()
        d = dict(id=db.new_id("ds"), workspace=ws, name=name, revision=0, created_at=t, updated_at=t,
                 sample=int(sample), description=description)
        con.execute("INSERT INTO datasets VALUES (:id,:workspace,:name,:revision,:created_at,:updated_at,:sample,:description)", d)
        return dataset_out(con, d)


def list_datasets(ws: str, cursor=None, limit=None) -> dict:
    with db.connect() as con:
        rows = db.all_(con, "SELECT * FROM datasets WHERE workspace=? ORDER BY sample DESC, created_at DESC", ws)
        return _page(rows, cursor, limit, lambda d: dataset_out(con, d))


def read_dataset(ws: str, dataset_id: str) -> dict:
    with db.connect() as con:
        return dataset_out(con, get_dataset(con, ws, dataset_id))


def rename_dataset(ws: str, dataset_id: str, name: str) -> dict:
    name = (name or "").strip()
    if not name or len(name) > 120:
        raise ApiError(422, "validation_error", "Give the dataset a name of 1–120 characters.")
    with db.tx() as con:
        get_dataset(con, ws, dataset_id)
        con.execute("UPDATE datasets SET name=?, updated_at=? WHERE id=?", (name, db.now(), dataset_id))
        return dataset_out(con, get_dataset(con, ws, dataset_id))


def delete_dataset(ws: str, dataset_id: str) -> None:
    import shutil
    with db.tx() as con:
        d = get_dataset(con, ws, dataset_id)
        if d["sample"] and ws == config.PUBLIC_WORKSPACE:
            raise ApiError(409, "protected_sample", "The saved Duke example cannot be deleted from the public workspace.")
        active = con.execute(f"SELECT COUNT(*) FROM jobs WHERE dataset_id=? AND status IN {ACTIVE}", (dataset_id,)).fetchone()[0]
        if active:
            raise ApiError(409, "active_job_conflict", "A job is still running on this dataset. Cancel it first.")
        jobs = [r[0] for r in con.execute("SELECT id FROM jobs WHERE dataset_id=?", (dataset_id,))]
        plans = [r[0] for r in con.execute("SELECT id FROM plans WHERE dataset_id=?", (dataset_id,))]
        exports = db.all_(con, f"SELECT * FROM exports WHERE job_id IN ({','.join('?' * len(jobs))})", *jobs) if jobs else []
        for e in exports:
            if e.get("path"):
                (config.DATA_DIR / e["path"]).unlink(missing_ok=True)
        for j in jobs:
            con.execute("DELETE FROM job_items WHERE job_id=?", (j,))
            con.execute("DELETE FROM exports WHERE job_id=?", (j,))
        for p in plans:
            con.execute("DELETE FROM plan_items WHERE plan_id=?", (p,))
        con.execute("DELETE FROM jobs WHERE dataset_id=?", (dataset_id,))
        con.execute("DELETE FROM plans WHERE dataset_id=?", (dataset_id,))
        con.execute("DELETE FROM validations WHERE dataset_id=?", (dataset_id,))
        con.execute("DELETE FROM items WHERE dataset_id=?", (dataset_id,))
        con.execute("DELETE FROM datasets WHERE id=?", (dataset_id,))
    for j in jobs:
        shutil.rmtree(config.DATA_DIR / "outputs" / j, ignore_errors=True)
    shutil.rmtree(config.DATA_DIR / "items" / dataset_id, ignore_errors=True)


# ---------------------------------------------------------------- items

def item_out(it: dict) -> dict:
    return dict(id=it["id"], sha256=it["sha256"], filename=it["filename"], metadata=it["metadata"],
                eligibility=it["eligibility"], reason_codes=it["reason_codes"], notes=it["notes"],
                created_at=it["created_at"])


def add_item(ws: str, dataset_id: str, content: bytes, filename: str, metadata: dict | None) -> dict:
    filename = (filename or "upload").replace("\\", "/").split("/")[-1][:200]
    image, header_meta, notes = imaging.read_file(content, filename)
    user_meta = clean_metadata(metadata)
    meta = {**user_meta, **header_meta}  # header values win for acquisition fields
    for k, v in header_meta.items():
        if k in user_meta and user_meta[k] != v:
            notes.append(f"{k}: header value {v} used instead of the CSV value {user_meta[k]}.")
    sha = hashlib.sha256(content).hexdigest()
    with db.tx() as con:
        d = get_dataset(con, ws, dataset_id)
        n = con.execute("SELECT COUNT(*) FROM items WHERE dataset_id=?", (dataset_id,)).fetchone()[0]
        if n >= config.MAX_ITEMS_PER_DATASET:
            raise ApiError(429, "limit_reached", f"Datasets are limited to {config.MAX_ITEMS_PER_DATASET} files.")
        seq = (con.execute("SELECT COALESCE(MAX(seq), -1) FROM items WHERE dataset_id=?", (dataset_id,)).fetchone()[0]) + 1
        item_id = db.new_id("it")
        rel = f"items/{dataset_id}/{item_id}.npy"
        imaging.atomic_save_npy(config.DATA_DIR / rel, image)
        it = dict(id=item_id, dataset_id=dataset_id, filename=filename, sha256=sha, metadata=db.dumps(meta),
                  eligibility="unchecked", reason_codes="[]", notes=db.dumps(notes), image_path=rel,
                  created_at=db.now(), seq=seq)
        con.execute("INSERT INTO items VALUES (:id,:dataset_id,:filename,:sha256,:metadata,:eligibility,"
                    ":reason_codes,:notes,:image_path,:created_at,:seq)", it)
        con.execute("UPDATE datasets SET revision=revision+1, updated_at=? WHERE id=?", (db.now(), d["id"]))
        return item_out(db.one(con, "SELECT * FROM items WHERE id=?", item_id))


def list_items(ws: str, dataset_id: str, cursor=None, limit=None, eligibility=None) -> dict:
    with db.connect() as con:
        get_dataset(con, ws, dataset_id)
        if eligibility:
            rows = db.all_(con, "SELECT * FROM items WHERE dataset_id=? AND eligibility=? ORDER BY seq", dataset_id, eligibility)
        else:
            rows = db.all_(con, "SELECT * FROM items WHERE dataset_id=? ORDER BY seq", dataset_id)
        return _page(rows, cursor, limit, item_out)


def get_item(con, ws: str, dataset_id: str, item_id: str) -> dict:
    get_dataset(con, ws, dataset_id)
    it = db.one(con, "SELECT * FROM items WHERE id=? AND dataset_id=?", item_id, dataset_id)
    if not it:
        raise ApiError(404, "not_found", "File not found in this dataset.")
    return it


def delete_item(ws: str, dataset_id: str, item_id: str) -> None:
    with db.tx() as con:
        it = get_item(con, ws, dataset_id, item_id)
        used = con.execute("SELECT COUNT(*) FROM job_items WHERE source_item_id=?", (item_id,)).fetchone()[0]
        if used:
            raise ApiError(409, "item_referenced", "A job used this file, so it stays for lineage. Create a new dataset instead.")
        con.execute("DELETE FROM items WHERE id=?", (item_id,))
        con.execute("UPDATE datasets SET revision=revision+1, updated_at=? WHERE id=?", (db.now(), dataset_id))
    (config.DATA_DIR / it["image_path"]).unlink(missing_ok=True)


def item_image(ws: str, dataset_id: str, item_id: str):
    with db.connect() as con:
        it = get_item(con, ws, dataset_id, item_id)
    return imaging.load_npy(config.DATA_DIR / it["image_path"])


# ---------------------------------------------------------------- validation

def _assess(items: list[dict]) -> dict[str, tuple[str, list[str]]]:
    seen_sha: dict[str, str] = {}
    splits_by_patient: dict[str, set] = defaultdict(set)
    for it in items:
        m = it["metadata"]
        if m.get("patient_key") and m.get("split") and m["split"] != "unspecified":
            splits_by_patient[m["patient_key"]].add(m["split"])
    conflicted = {p for p, s in splits_by_patient.items() if len(s) > 1}
    out = {}
    for it in items:
        m = it["metadata"]
        unsupported, missing = [], []
        manu = m.get("manufacturer")
        if manu is None:
            missing.append("missing_manufacturer")
        elif manu not in engine.MANUFACTURERS:
            unsupported.append("manufacturer_unsupported")
        fs = m.get("field_strength_t")
        if fs is None:
            missing.append("missing_field_strength")
        elif fs not in engine.FIELD_STRENGTHS:
            unsupported.append("field_strength_unsupported")
        if m.get("echo_time_ms") is None:
            missing.append("missing_echo_time")
        elif not m["echo_time_ms"] > 0:
            unsupported.append("echo_time_invalid")
        seq = m.get("sequence")
        if seq is None:
            missing.append("missing_sequence")
        elif not imaging.sequence_supported(seq):
            unsupported.append("sequence_unsupported")
        if unsupported:
            out[it["id"]] = ("unsupported", unsupported)
        elif missing:
            out[it["id"]] = ("metadata_missing", missing)
        elif it["sha256"] in seen_sha:
            out[it["id"]] = ("duplicate", [f"duplicate_of:{seen_sha[it['sha256']]}"])
        elif m.get("patient_key") in conflicted:
            out[it["id"]] = ("split_conflict", ["patient_in_multiple_splits"])
        else:
            out[it["id"]] = ("eligible", [])
        seen_sha.setdefault(it["sha256"], it["id"])
    return out


def validate(ws: str, dataset_id: str) -> dict:
    with db.tx() as con:
        d = get_dataset(con, ws, dataset_id)
        items = db.all_(con, "SELECT * FROM items WHERE dataset_id=? ORDER BY seq", dataset_id)
        if not items:
            raise ApiError(422, "empty_dataset", "Add files before validating.")
        assessed = _assess(items)
        groups: dict[tuple, dict] = {}
        split_patients: dict[str, set] = defaultdict(set)
        split_slices: Counter = Counter()
        issues = []
        for it in items:
            elig, reasons = assessed[it["id"]]
            con.execute("UPDATE items SET eligibility=?, reason_codes=? WHERE id=?", (elig, db.dumps(reasons), it["id"]))
            m = it["metadata"]
            if elig != "eligible":
                for r in reasons:
                    issues.append(dict(item_id=it["id"], filename=it["filename"], eligibility=elig, reason=r))
                continue
            key = (m["manufacturer"], m["field_strength_t"])
            g = groups.setdefault(key, dict(manufacturer=key[0], field_strength_t=key[1], patients=set(), slice_count=0))
            g["slice_count"] += 1
            if m.get("patient_key"):
                g["patients"].add(m["patient_key"])
            split = m.get("split", "unspecified")
            split_slices[split] += 1
            if m.get("patient_key"):
                split_patients[split].add(m["patient_key"])
        eligible = [it for it in items if assessed[it["id"]][0] == "eligible"]
        group_list = [dict(manufacturer=g["manufacturer"], field_strength_t=g["field_strength_t"],
                           patient_count=len(g["patients"]), slice_count=g["slice_count"])
                      for g in sorted(groups.values(), key=lambda g: (g["manufacturer"], g["field_strength_t"]))]
        snapshot = dict(
            groups=group_list, issues=issues,
            missing_patient_keys=sum(1 for it in items if not it["metadata"].get("patient_key")),
            eligible_count=len(eligible), total_count=len(items),
            patient_count=len({it["metadata"]["patient_key"] for it in items if it["metadata"].get("patient_key")}),
            eligible_patient_count=len({it["metadata"]["patient_key"] for it in eligible if it["metadata"].get("patient_key")}),
            eligibility_counts=dict(Counter(a[0] for a in assessed.values())),
            splits={s: dict(patient_count=len(split_patients[s]), slice_count=split_slices[s]) for s in SPLITS if split_slices[s]},
            items=[dict(item_id=it["id"], eligibility=assessed[it["id"]][0], reasons=assessed[it["id"]][1]) for it in items])
        v = dict(id=db.new_id("val"), dataset_id=dataset_id, dataset_revision=d["revision"],
                 snapshot=db.dumps(snapshot), created_at=db.now())
        con.execute("INSERT INTO validations VALUES (:id,:dataset_id,:dataset_revision,:snapshot,:created_at)", v)
        return validation_out(db.one(con, "SELECT * FROM validations WHERE id=?", v["id"]))


def validation_out(v: dict) -> dict:
    s = v["snapshot"]
    return dict(id=v["id"], dataset_id=v["dataset_id"], dataset_revision=v["dataset_revision"], created_at=v["created_at"],
                **{k: s[k] for k in ("groups", "issues", "missing_patient_keys", "eligible_count", "total_count",
                                     "patient_count", "eligible_patient_count", "eligibility_counts", "splits")})


def read_validation(ws: str, validation_id: str) -> dict:
    with db.connect() as con:
        v = db.one(con, "SELECT * FROM validations WHERE id=?", validation_id)
        if not v:
            raise ApiError(404, "not_found", "Validation not found.")
        get_dataset(con, ws, v["dataset_id"])
        return validation_out(v)


# ---------------------------------------------------------------- plans

def plan_out(p: dict) -> dict:
    return dict(id=p["id"], dataset_id=p["dataset_id"], dataset_revision=p["dataset_revision"],
                validation_id=p["validation_id"], configuration=p["configuration"], model_version=p["model_version"],
                sample_item_id=p["sample_item_id"], counts=p["counts"], issue_counts=p["issue_counts"],
                created_at=p["created_at"], target_label=describe_target(p["configuration"]["target"]))


def create_plan(ws: str, dataset_id: str, body: dict) -> dict:
    recipe = body.get("recipe")
    if recipe not in ("augment", "harmonise"):
        raise ApiError(422, "validation_error", "recipe must be augment (add edited copies) or harmonise (use one target setting).")
    target = normalise_target(body.get("target"))
    axis = "manufacturer" if "manufacturer" in target else "field_strength_t"
    preset_id = body.get("preset_id") or engine.DEFAULT_PRESET[axis]
    if preset_id not in engine.PRESETS or engine.PRESETS[preset_id]["axis"] != axis:
        raise ApiError(422, "validation_error", f"preset_id must be one of the {axis} presets: {engine.DEFAULT_PRESET[axis]}.")
    seed = int(body.get("seed", 42))
    if seed < 0:
        raise ApiError(422, "validation_error", "seed must be 0 or more.")
    max_edits = body.get("max_edits")
    if max_edits is not None:
        max_edits = int(max_edits)
        if max_edits < 0:
            raise ApiError(422, "validation_error", "max_edits must be 0 or more.")
    with db.tx() as con:
        d = get_dataset(con, ws, dataset_id)
        v = db.one(con, "SELECT * FROM validations WHERE id=? AND dataset_id=?", body.get("validation_id"), dataset_id)
        if not v:
            raise ApiError(404, "not_found", "Validation not found for this dataset. Validate the dataset first.")
        if v["dataset_revision"] != d["revision"]:
            raise ApiError(409, "stale_plan", "The dataset changed after this validation. Validate it again, then plan.",
                           dict(validation_revision=v["dataset_revision"], dataset_revision=d["revision"]))
        items = {it["id"]: it for it in db.all_(con, "SELECT * FROM items WHERE dataset_id=?", dataset_id)}
        rows, counts, issue_counts = [], Counter(), Counter()
        edits = 0
        sample = None
        for seq, entry in enumerate(v["snapshot"]["items"]):
            it = items[entry["item_id"]]
            m = it["metadata"]
            if entry["eligibility"] != "eligible":
                action, reason = "exclude", entry["eligibility"] + (f": {', '.join(entry['reasons'])}" if entry["reasons"] else "")
                issue_counts[entry["eligibility"]] += 1
            elif matches_target(m, target):
                action, reason = ("keep_original" if recipe == "augment" else "pass_through"), "already_matches_target"
            elif recipe == "augment" and m.get("split") in ("validation", "test"):
                action, reason = "keep_original", "held_out_split"
                issue_counts["held_out_split"] += 1
            elif max_edits is not None and edits >= max_edits:
                # Augment keeps every original, so slices over the cap stay as originals; harmonise has no unedited copy to offer.
                action, reason = ("keep_original" if recipe == "augment" else "skip"), "edit_cap"
                issue_counts["edit_cap"] += 1
            else:
                action, reason = "edit", None
                edits += 1
                sample = sample or it["id"]
            counts[action] += 1
            rows.append((seq, it["id"], action, reason))
        configuration = dict(validation_id=v["id"], recipe=recipe, target=target, preset_id=preset_id, seed=seed,
                             max_edits=max_edits)
        p = dict(id=db.new_id("plan"), dataset_id=dataset_id, dataset_revision=d["revision"], validation_id=v["id"],
                 configuration=db.dumps(configuration), model_version=engine.model_version(), sample_item_id=sample,
                 counts=db.dumps(dict(counts)), issue_counts=db.dumps(dict(issue_counts)), created_at=db.now())
        con.execute("INSERT INTO plans VALUES (:id,:dataset_id,:dataset_revision,:validation_id,:configuration,"
                    ":model_version,:sample_item_id,:counts,:issue_counts,:created_at)", p)
        con.executemany("INSERT INTO plan_items VALUES (?,?,?,?,?)", [(p["id"], i, s, a, r) for s, i, a, r in rows])
        return plan_out(db.one(con, "SELECT * FROM plans WHERE id=?", p["id"]))


def get_plan(con, ws: str, plan_id: str) -> dict:
    p = db.one(con, "SELECT * FROM plans WHERE id=?", plan_id)
    if not p:
        raise ApiError(404, "not_found", "Plan not found.")
    get_dataset(con, ws, p["dataset_id"])
    return p


def read_plan(ws: str, plan_id: str) -> dict:
    with db.connect() as con:
        return plan_out(get_plan(con, ws, plan_id))


def list_plan_items(ws: str, plan_id: str, cursor=None, limit=None, action=None) -> dict:
    with db.connect() as con:
        get_plan(con, ws, plan_id)
        sql = ("SELECT pi.*, i.filename, i.metadata FROM plan_items pi JOIN items i ON i.id=pi.item_id "
               "WHERE pi.plan_id=?" + (" AND pi.action=?" if action else "") + " ORDER BY pi.seq")
        rows = db.all_(con, sql, *([plan_id, action] if action else [plan_id]))
        return _page(rows, cursor, limit, lambda r: dict(item_id=r["item_id"], action=r["action"], reason=r["reason"],
                                                          filename=r["filename"], source=r["metadata"]))


# ---------------------------------------------------------------- jobs

def job_counts(con, job_id: str) -> dict:
    c = dict(con.execute("SELECT status, COUNT(*) FROM job_items WHERE job_id=? GROUP BY status", (job_id,)).fetchall())
    total = sum(c.values())
    done = sum(c.get(s, 0) for s in ("edited", "passed_through", "skipped", "failed", "cancelled"))
    edits_total = con.execute("SELECT COUNT(*) FROM job_items WHERE job_id=? AND synthetic=1", (job_id,)).fetchone()[0]
    return dict(total=total, done=done, edits_total=edits_total, **{s: c.get(s, 0) for s in
                ("queued", "running", "edited", "passed_through", "skipped", "failed", "cancelled")})


def job_out(con, j: dict) -> dict:
    p = db.one(con, "SELECT configuration, dataset_revision FROM plans WHERE id=?", j["plan_id"])
    d = db.one(con, "SELECT name FROM datasets WHERE id=?", j["dataset_id"])
    elapsed = None
    if j["started_at"]:
        end = j["finished_at"] or db.now()
        elapsed = round((_ts(end) - _ts(j["started_at"])).total_seconds(), 1)
    return dict(id=j["id"], plan_id=j["plan_id"], dataset_id=j["dataset_id"], dataset_name=d["name"] if d else None,
                mode=j["mode"], status=j["status"], counts=job_counts(con, j["id"]), model_version=j["model_version"],
                replay=bool(j["replay"]), retry_of=j["retry_of"], backend=j["backend"],
                cancel_requested=bool(j["cancel_requested"]), created_at=j["created_at"], started_at=j["started_at"],
                finished_at=j["finished_at"], elapsed_s=elapsed, error=j["error"], client=j["client"],
                configuration=p["configuration"] if p else None,
                target_label=describe_target(p["configuration"]["target"]) if p else None)


def _ts(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%S.%fZ").replace(tzinfo=timezone.utc)


def get_job(con, ws: str, job_id: str) -> dict:
    j = db.one(con, "SELECT * FROM jobs WHERE id=? AND workspace=?", job_id, ws)
    if not j:
        raise ApiError(404, "not_found", "Job not found in this workspace.")
    return j


def _modal_ready() -> bool:
    return bool(config.MODAL_URL and config.MODAL_SECRET)


def _choose_backend(live_edits: int, all_replayed: bool) -> str:
    """replay: every edit has a saved result; modal: GPU worker for larger batches; cpu otherwise."""
    if all_replayed:
        return "replay"
    if _modal_ready() and live_edits >= config.MODAL_MIN_EDITS:
        return "modal"
    return "cpu"


def create_job(ws: str, body: dict, source: str = "api") -> dict:
    mode = body.get("mode")
    if mode not in ("preview", "batch"):
        raise ApiError(422, "validation_error", "mode must be preview or batch.")
    with db.tx() as con:
        p = get_plan(con, ws, body.get("plan_id") or "")
        d = get_dataset(con, ws, p["dataset_id"])
        if d["revision"] != p["dataset_revision"]:
            raise ApiError(409, "stale_plan", "The dataset changed after this plan was saved. Validate again and create a new plan.",
                           dict(plan_revision=p["dataset_revision"], dataset_revision=d["revision"]))
        active = con.execute(f"SELECT COUNT(*) FROM jobs WHERE workspace=? AND status IN {ACTIVE}", (ws,)).fetchone()[0]
        if active >= config.MAX_ACTIVE_JOBS:
            raise ApiError(429, "queue_full", f"{active} jobs are already queued or running in this workspace. Wait or cancel one.")
        cfg = p["configuration"]
        plan_items = db.all_(con, "SELECT pi.*, i.metadata, i.sha256, i.seq AS item_seq FROM plan_items pi "
                                  "JOIN items i ON i.id=pi.item_id WHERE plan_id=? ORDER BY pi.seq", p["id"])
        if mode == "preview":
            item_id = body.get("item_id") or p["sample_item_id"]
            chosen = [r for r in plan_items if r["item_id"] == item_id]
            if not chosen:
                raise ApiError(422, "nothing_to_edit", "This plan has no slice to preview: every file already matches the target or was excluded.")
            r = chosen[0]
            if r["action"] == "exclude" or matches_target(r["metadata"], cfg["target"]):
                raise ApiError(422, "nothing_to_edit", "Pick an eligible slice that differs from the requested target.")
            plan_items = [dict(r, action="edit")]
        rows = []
        for r in plan_items:
            seed = cfg["seed"] + r["item_seq"]
            if r["action"] == "edit":
                rows.append(dict(r, status="queued", synthetic=1, seed=seed, reason=None))
            elif r["action"] in ("keep_original", "pass_through"):
                rows.append(dict(r, status="queued", synthetic=0, seed=None, reason=r["reason"]))
            else:
                rows.append(dict(r, status="skipped", synthetic=0, seed=None, reason=r["reason"]))
        edits = [r for r in rows if r["synthetic"]]
        replayable = [r for r in edits if replay.has(r["sha256"], cfg["target"], cfg["preset_id"], r["seed"])]
        all_replayed = bool(edits) and len(replayable) == len(edits)
        cached = [r for r in edits if r not in replayable
                  and replay.cache_path(replay.key(r["sha256"], cfg["target"], cfg["preset_id"], r["seed"])).exists()]
        live_edits = len(edits) - len(replayable) - len(cached)
        limit = config.MAX_EDITS_GPU if _modal_ready() else config.MAX_EDITS_CPU
        if live_edits > limit:
            raise ApiError(422, "limit_reached",
                           f"This batch needs {live_edits} new edits; this service runs at most {limit} per job. "
                           "Create a plan with max_edits set, or split the dataset.",
                           dict(live_edits=live_edits, limit=limit))
        job = dict(id=db.new_id("job"), workspace=ws, plan_id=p["id"], dataset_id=d["id"], mode=mode, status="queued",
                   model_version=p["model_version"], replay=int(all_replayed), retry_of=body.get("retry_of"),
                   backend=_choose_backend(live_edits, all_replayed), cancel_requested=0, worker_id=None,
                   heartbeat_at=None, created_at=db.now(), started_at=None, finished_at=None, error=None, client=source)
        con.execute("INSERT INTO jobs VALUES (:id,:workspace,:plan_id,:dataset_id,:mode,:status,:model_version,:replay,"
                    ":retry_of,:backend,:cancel_requested,:worker_id,:heartbeat_at,:created_at,:started_at,:finished_at,"
                    ":error,:client)", job)
        _insert_job_items(con, job["id"], rows, cfg["target"])
        return job_out(con, job)


def _insert_job_items(con, job_id: str, rows: list[dict], target: dict) -> None:
    for i, r in enumerate(rows):
        con.execute("INSERT INTO job_items (id, job_id, seq, source_item_id, status, synthetic, seed, source, "
                    "requested_target, reason) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (f"ji_{job_id[4:]}_{i:04d}", job_id, i, r["item_id"], r["status"], r["synthetic"], r["seed"],
                     db.dumps(r["metadata"]), db.dumps(target), r["reason"]))
    if all(r["status"] == "skipped" for r in rows):
        con.execute("UPDATE jobs SET status='succeeded', started_at=?, finished_at=? WHERE id=?", (db.now(), db.now(), job_id))


def list_jobs(ws: str, cursor=None, limit=None, dataset_id=None, status=None) -> dict:
    sql, args = "SELECT * FROM jobs WHERE workspace=?", [ws]
    if dataset_id:
        sql, args = sql + " AND dataset_id=?", args + [dataset_id]
    if status:
        sql, args = sql + " AND status=?", args + [status]
    with db.connect() as con:
        rows = db.all_(con, sql + " ORDER BY created_at DESC", *args)
        return _page(rows, cursor, limit, lambda j: job_out(con, j))


def read_job(ws: str, job_id: str) -> dict:
    with db.connect() as con:
        return job_out(con, get_job(con, ws, job_id))


def job_item_out(r: dict) -> dict:
    return dict(id=r["id"], source_item_id=r["source_item_id"], filename=r.get("filename"), status=r["status"],
                synthetic=bool(r["synthetic"]), seed=r["seed"], source=r["source"], requested_target=r["requested_target"],
                reader_verdicts=r["reader_verdicts"], artefacts=r["artefacts"], reason=r["reason"], metrics=r["metrics"],
                replay=bool(r["replay"]), elapsed_s=r["elapsed_s"])


def list_job_items(ws: str, job_id: str, cursor=None, limit=None, status=None) -> dict:
    with db.connect() as con:
        get_job(con, ws, job_id)
        sql = ("SELECT ji.*, i.filename FROM job_items ji JOIN items i ON i.id=ji.source_item_id WHERE ji.job_id=?"
               + (" AND ji.status=?" if status else "") + " ORDER BY ji.seq")
        rows = db.all_(con, sql, *([job_id, status] if status else [job_id]))
        return _page(rows, cursor, limit, job_item_out)


ARTEFACT_KINDS = ("original_png", "edited_png", "difference_png", "original_npy", "edited_npy")


def artefact(ws: str, job_id: str, item_id: str, kind: str) -> tuple[bytes, str]:
    if kind not in ARTEFACT_KINDS:
        raise ApiError(404, "not_found", "Unknown artefact kind.")
    with db.connect() as con:
        get_job(con, ws, job_id)
        r = db.one(con, "SELECT ji.*, i.image_path FROM job_items ji JOIN items i ON i.id=ji.source_item_id "
                        "WHERE ji.job_id=? AND ji.id=?", job_id, item_id)
    if not r:
        raise ApiError(404, "not_found", "Job item not found.")
    source = imaging.load_npy(config.DATA_DIR / r["image_path"])
    if kind == "original_png":
        return imaging.to_png(source), "image/png"
    if kind == "original_npy":
        return imaging.npy_bytes(source), "application/octet-stream"
    path = config.DATA_DIR / "outputs" / job_id / f"{item_id}.npy"
    if kind not in r["artefacts"] or not path.exists():
        raise ApiError(404, "not_found", "This item has no edited image (it was not edited, or it failed).")
    edited = imaging.load_npy(path)
    if kind == "edited_png":
        return imaging.to_png(edited), "image/png"
    if kind == "difference_png":
        return imaging.diff_png(source, edited), "image/png"
    return imaging.npy_bytes(edited), "application/octet-stream"


def cancel_job(ws: str, job_id: str) -> dict:
    with db.tx() as con:
        j = get_job(con, ws, job_id)
        if j["status"] == "queued":
            con.execute("UPDATE job_items SET status='cancelled', reason='cancelled_before_start' WHERE job_id=? AND status='queued'", (job_id,))
            con.execute("UPDATE jobs SET status='cancelled', cancel_requested=1, finished_at=? WHERE id=?", (db.now(), job_id))
        elif j["status"] == "running":
            con.execute("UPDATE jobs SET status='cancelling', cancel_requested=1 WHERE id=?", (job_id,))
        return job_out(con, get_job(con, ws, job_id))


def retry_job(ws: str, job_id: str) -> dict:
    with db.tx() as con:
        j = get_job(con, ws, job_id)
        if j["status"] not in TERMINAL:
            raise ApiError(409, "active_job_conflict", "The job is still running. Wait for it to finish before retrying.")
        failed = db.all_(con, "SELECT ji.*, i.sha256 FROM job_items ji JOIN items i ON i.id=ji.source_item_id "
                              "WHERE job_id=? AND ji.status IN ('failed','cancelled') ORDER BY seq", job_id)
        if not failed:
            raise ApiError(422, "nothing_to_retry", "No failed or cancelled items to retry.")
        active = con.execute(f"SELECT COUNT(*) FROM jobs WHERE workspace=? AND status IN {ACTIVE}", (ws,)).fetchone()[0]
        if active >= config.MAX_ACTIVE_JOBS:
            raise ApiError(429, "queue_full", "Too many jobs are queued or running. Wait or cancel one.")
        p = db.one(con, "SELECT * FROM plans WHERE id=?", j["plan_id"])
        cfg = p["configuration"]
        edits = [r for r in failed if r["synthetic"]]
        replayable = [r for r in edits if replay.has(r["sha256"], cfg["target"], cfg["preset_id"], r["seed"])]
        live = len(edits) - len(replayable)
        new = dict(id=db.new_id("job"), workspace=ws, plan_id=j["plan_id"], dataset_id=j["dataset_id"], mode=j["mode"],
                   status="queued", model_version=j["model_version"], replay=int(bool(edits) and not live),
                   retry_of=j["id"], backend=_choose_backend(live, bool(edits) and not live), cancel_requested=0,
                   worker_id=None, heartbeat_at=None, created_at=db.now(), started_at=None, finished_at=None,
                   error=None, client=j["client"])
        con.execute("INSERT INTO jobs VALUES (:id,:workspace,:plan_id,:dataset_id,:mode,:status,:model_version,:replay,"
                    ":retry_of,:backend,:cancel_requested,:worker_id,:heartbeat_at,:created_at,:started_at,:finished_at,"
                    ":error,:client)", new)
        plan_reason = {r["item_id"]: r["reason"] for r in
                       db.all_(con, "SELECT item_id, reason FROM plan_items WHERE plan_id=?", j["plan_id"])}
        rows = [dict(item_id=r["source_item_id"], metadata=r["source"], status="queued", synthetic=r["synthetic"],
                     seed=r["seed"], reason=None if r["synthetic"] else plan_reason.get(r["source_item_id"]))
                for r in failed]
        _insert_job_items(con, new["id"], rows, cfg["target"])
        return job_out(con, new)


# ---------------------------------------------------------------- service status

def worker_alive() -> dict | None:
    with db.connect() as con:
        w = db.one(con, "SELECT * FROM worker_status ORDER BY heartbeat_at DESC LIMIT 1")
    if not w:
        return None
    age = (datetime.now(timezone.utc) - _ts(w["heartbeat_at"])).total_seconds()
    return dict(w, age_s=round(age, 1), alive=age < 30)


def capabilities() -> dict:
    return dict(
        api_version=config.API_VERSION, model_version=engine.model_version(),
        preset_ids=list(engine.PRESETS), presets={k: dict(v) for k, v in engine.PRESETS.items()},
        input_formats=["dicom", "png", "npy"], sequences=["ax t1 (axial T1, pre-contrast)"],
        manufacturers=list(engine.MANUFACTURERS), field_strengths_t=list(engine.FIELD_STRENGTHS),
        editable_axes=["field_strength_t", "manufacturer"], recipes=["augment", "harmonise"],
        readers=engine.READERS, preprocessing_version=engine.PREPROCESSING_VERSION,
        echo_time_ms_training_range=[engine.echo_stats()["min"], engine.echo_stats()["max"]],
        limits=dict(max_upload_mb=config.MAX_UPLOAD_BYTES // (1024 * 1024), max_items_per_dataset=config.MAX_ITEMS_PER_DATASET,
                    max_datasets=config.MAX_DATASETS, max_active_jobs=config.MAX_ACTIVE_JOBS,
                    max_live_edits_per_job=config.MAX_EDITS_GPU if _modal_ready() else config.MAX_EDITS_CPU,
                    gpu_worker=_modal_ready(), public_retention_days=config.RETENTION_DAYS),
        scope=("Pre-contrast axial T1 breast MRI slices from GE and Siemens at 1.5 T or 3.0 T. One scanner axis per run; "
               "EchoTime stays at its source value. Outputs are synthetic research images, not for diagnosis."))


def cleanup_public(days: int | None = None) -> int:
    """Delete non-sample public datasets older than the retention period. Returns how many were removed."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=days or config.RETENTION_DAYS)).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    with db.connect() as con:
        old = [r[0] for r in con.execute("SELECT id FROM datasets WHERE workspace=? AND sample=0 AND updated_at<?",
                                         (config.PUBLIC_WORKSPACE, cutoff))]
    n = 0
    for ds in old:
        try:
            delete_dataset(config.PUBLIC_WORKSPACE, ds)
            n += 1
        except ApiError:
            pass
    return n


def body_hash(payload) -> str:
    if isinstance(payload, bytes):
        return hashlib.sha256(payload).hexdigest()
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()
