"""End-to-end API tests on a temporary workspace. Run: python -m pytest -q tests

Set MRIONE_TEST_EDIT=0 to exercise the API with preprocessed synthetic slices.
"""
import io
import json
import os
import tempfile
import zipfile
from pathlib import Path

import numpy as np
import pytest

TMP = tempfile.mkdtemp(prefix="mrione_test_")
os.environ["MRIONE_DATA_DIR"] = TMP
os.environ["MRIONE_TOKENS"] = "team:test-token,other:other-token"
os.environ["MRIONE_MAX_EDITS_CPU"] = "3"

from fastapi.testclient import TestClient  # noqa: E402

from mrione import api, config, db, engine, imaging, worker  # noqa: E402

H = {"Authorization": "Bearer test-token"}
RUN_EDITS = os.environ.get("MRIONE_TEST_EDIT", "1") == "1"
SPLIT = config.SPLITS_DIR / "test.csv"


@pytest.fixture(scope="module")
def client():
    db.init()
    return TestClient(api.app)


def fixture_rows(n):
    if not RUN_EDITS:
        return [
            {"image_path": index, "manufacturer_label": group,
             "magnetic_field_strength": strength, "echo_time": 3.0,
             "patient_id": f"synthetic-{index}"}
            for group, strength in enumerate((1.5, 3.0))
            for index in range(group * n, (group + 1) * n)
        ]

    import pandas as pd
    df = pd.read_csv(SPLIT)
    out = []
    for fs in (1.5, 3.0):
        sub = df[df.magnetic_field_strength == fs].head(n)
        out += sub.to_dict("records")
    return out


def npy(source):
    if RUN_EDITS:
        arr = np.load(config.RESEARCH_ROOT / source.replace("\\", "/"))
    else:
        arr = np.random.default_rng(source).random((128, 128), dtype=np.float32)
    buf = io.BytesIO()
    np.save(buf, arr.astype(np.float32))
    return buf.getvalue()


def meta(r, **kw):
    m = dict(sequence="ax t1", manufacturer="GE" if r["manufacturer_label"] == 0 else "Siemens",
             field_strength_t=float(r["magnetic_field_strength"]), echo_time_ms=float(r["echo_time"]),
             patient_key=r["patient_id"], split="train")
    m.update(kw)
    return json.dumps(m)


def run_worker_once():
    job = worker.claim()
    assert job, "no job claimed"
    worker.run_job(job)
    return job["id"]


def test_auth_and_errors(client):
    r = client.get("/v1/datasets")
    assert r.status_code == 401 and r.json()["code"] == "unauthorized" and r.json()["trace_id"]
    assert client.get("/v1/datasets/ds_nope", headers=H).json()["code"] == "not_found"
    assert client.post("/v1/datasets", json={"name": ""}, headers=H).status_code == 422


def test_full_flow(client, monkeypatch):
    if not RUN_EDITS:
        # The companion research checkout supplies preprocessing and model code.
        monkeypatch.setattr(imaging, "_preprocess", lambda pixels: pixels)
        monkeypatch.setattr(engine, "echo_stats", lambda: {"min": 2.0, "max": 20.0})

    r = client.post("/v1/datasets", json={"name": "Test set"}, headers={**H, "Idempotency-Key": "k1"})
    assert r.status_code == 201
    ds = r.json()
    again = client.post("/v1/datasets", json={"name": "Test set"}, headers={**H, "Idempotency-Key": "k1"})
    assert again.json()["id"] == ds["id"]
    assert client.post("/v1/datasets", json={"name": "Other"}, headers={**H, "Idempotency-Key": "k1"}).status_code == 409
    # Other workspaces cannot see it.
    assert client.get(f"/v1/datasets/{ds['id']}", headers={"Authorization": "Bearer other-token"}).status_code == 404

    rows = fixture_rows(4)  # rows 0-3: 1.5 T, rows 4-7: 3.0 T
    ids = []
    for r_ in (rows[0], rows[4], rows[5]):
        up = client.post(f"/v1/datasets/{ds['id']}/items", headers=H,
                         files={"file": ("slice.npy", npy(r_["image_path"]))}, data={"metadata_json": meta(r_)})
        assert up.status_code == 201, up.text
        ids.append(up.json()["id"])
    # Duplicate of the first file, a PNG with no metadata, a split conflict and an unsupported sequence.
    client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("dup.npy", npy(rows[0]["image_path"]))},
                data={"metadata_json": meta(rows[0])})
    png = io.BytesIO()
    from PIL import Image
    Image.fromarray((np.random.rand(64, 64) * 255).astype(np.uint8)).save(png, "PNG")
    client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("x.png", png.getvalue())})
    client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("conf.npy", npy(rows[1]["image_path"]))},
                data={"metadata_json": meta(rows[1], split="test", patient_key="P-conflict")})
    client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("conf2.npy", npy(rows[2]["image_path"]))},
                data={"metadata_json": meta(rows[2], split="train", patient_key="P-conflict")})
    client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("dyn.npy", npy(rows[3]["image_path"]))},
                data={"metadata_json": meta(rows[3], sequence="ax dyn pre", patient_key="P-dyn")})
    assert client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("a.txt", b"hello")}).json()["code"] == "unsupported_format"

    v = client.post(f"/v1/datasets/{ds['id']}/validations", headers=H).json()
    ec = v["eligibility_counts"]
    assert ec["duplicate"] == 1 and ec["metadata_missing"] == 1 and ec["split_conflict"] == 2 and ec["unsupported"] == 1
    assert v["eligible_count"] == 3 and v["dataset_revision"] == 8

    retired = client.post(f"/v1/datasets/{ds['id']}/plans", headers=H,
                          json={"validation_id": v["id"], "recipe": "augment", "target": {"manufacturer": "GE"}})
    assert retired.status_code == 422
    caps = client.get("/v1/capabilities", headers=H).json()
    assert caps["editable_axes"] == ["field_strength_t"] and caps["preset_ids"] == ["fs_t100_w3"]
    assert [reader["id"] for reader in caps["readers"]] == ["original_cnn"]

    plan = client.post(f"/v1/datasets/{ds['id']}/plans", headers=H,
                       json={"validation_id": v["id"], "recipe": "augment", "target": {"field_strength_t": 3.0}}).json()
    assert plan["counts"].get("edit") == 1 and plan["counts"].get("keep_original") == 2, plan
    pitems = client.get(f"/v1/plans/{plan['id']}/items", headers=H).json()["items"]
    assert sum(p["action"] == "exclude" for p in pitems) == 5

    # Stale plan after a change.
    extra = client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("late.npy", npy(rows[1]["image_path"]))},
                        data={"metadata_json": meta(rows[1], patient_key="P-late")}).json()
    assert client.post("/v1/jobs", headers=H, json={"plan_id": plan["id"], "mode": "batch"}).json()["code"] == "stale_plan"
    assert client.delete(f"/v1/datasets/{ds['id']}/items/{extra['id']}", headers=H).status_code == 204
    v = client.post(f"/v1/datasets/{ds['id']}/validations", headers=H).json()
    plan = client.post(f"/v1/datasets/{ds['id']}/plans", headers=H,
                       json={"validation_id": v["id"], "recipe": "harmonise", "target": {"field_strength_t": 3.0}}).json()
    assert plan["counts"] == {"edit": 1, "pass_through": 2, "exclude": 5}, plan

    if not RUN_EDITS:
        return
    job = client.post("/v1/jobs", headers={**H, "Idempotency-Key": "j1"}, json={"plan_id": plan["id"], "mode": "batch"}).json()
    assert job["status"] == "queued" and job["counts"]["skipped"] == 5
    assert client.post("/v1/jobs", headers={**H, "Idempotency-Key": "j1"}, json={"plan_id": plan["id"], "mode": "batch"}).json()["id"] == job["id"]
    run_worker_once()
    job = client.get(f"/v1/jobs/{job['id']}", headers=H).json()
    assert job["status"] == "succeeded" and job["counts"]["edited"] == 1 and job["counts"]["passed_through"] == 2, job
    items = client.get(f"/v1/jobs/{job['id']}/items", headers=H).json()["items"]
    edited = [i for i in items if i["status"] == "edited"][0]
    assert len(edited["reader_verdicts"]) == 1 and edited["metrics"]["ssim"] > 0
    for kind in ("original_png", "edited_png", "difference_png"):
        assert client.get(f"/v1/jobs/{job['id']}/items/{edited['id']}/artifacts/{kind}", headers=H).content[:4] == b"\x89PNG"
    arr = np.load(io.BytesIO(client.get(f"/v1/jobs/{job['id']}/items/{edited['id']}/artifacts/edited_npy", headers=H).content))
    assert arr.shape == (128, 128)

    exp = client.post(f"/v1/jobs/{job['id']}/exports", headers=H, json={"include_previews": True}).json()
    import time
    for _ in range(100):
        exp = client.get(f"/v1/exports/{exp['id']}", headers=H).json()
        if exp["status"] in ("ready", "failed"):
            break
        time.sleep(.1)
    assert exp["status"] == "ready", exp
    z = zipfile.ZipFile(io.BytesIO(client.get(f"/v1/exports/{exp['id']}/download", headers=H).content))
    man = json.loads(z.read("manifest.json"))
    assert man["counts"]["synthetic_images"] == 1 and man["counts"]["real_images"] == 2
    assert man["plan_id"] == plan["id"] and man["model_version"].startswith("mrione-duke")
    csv_text = z.read("items.csv").decode()
    assert csv_text.count("\n") == 1 + 3 + 5  # header, 3 usable rows, 5 skipped
    assert any(n.startswith("images/syn_") for n in z.namelist())

    # Determinism: a preview of the same slice with the same seed gives the same image.
    prev = client.post("/v1/jobs", headers=H, json={"plan_id": plan["id"], "mode": "preview"}).json()
    run_worker_once()
    pitem = client.get(f"/v1/jobs/{prev['id']}/items", headers=H).json()["items"][0]
    arr2 = np.load(io.BytesIO(client.get(f"/v1/jobs/{prev['id']}/items/{pitem['id']}/artifacts/edited_npy", headers=H).content))
    assert np.allclose(arr, arr2, atol=1e-4)

    # Deleting a dataset with history works when nothing is running.
    assert client.delete(f"/v1/datasets/{ds['id']}", headers=H).status_code == 204


@pytest.mark.skipif(not RUN_EDITS, reason="editor disabled")
def test_cancel_recover_retry(client):
    ds = client.post("/v1/datasets", json={"name": "Recovery"}, headers=H).json()
    for r_ in fixture_rows(2)[:2]:  # two 1.5 T slices
        client.post(f"/v1/datasets/{ds['id']}/items", headers=H, files={"file": ("s.npy", npy(r_["image_path"]))},
                    data={"metadata_json": meta(r_)})
    v = client.post(f"/v1/datasets/{ds['id']}/validations", headers=H).json()
    plan = client.post(f"/v1/datasets/{ds['id']}/plans", headers=H,
                       json={"validation_id": v["id"], "recipe": "augment", "target": {"field_strength_t": 3.0}}).json()
    assert plan["counts"] == {"edit": 2}
    # Queued job cancelled before start.
    j1 = client.post("/v1/jobs", headers=H, json={"plan_id": plan["id"], "mode": "batch"}).json()
    j1 = client.post(f"/v1/jobs/{j1['id']}/cancel", headers=H).json()
    assert j1["status"] == "cancelled" and j1["counts"]["cancelled"] == 2
    # Partial export needs a choice; nothing usable -> nothing_to_export.
    assert client.post(f"/v1/jobs/{j1['id']}/exports", headers=H, json={}).json()["code"] == "nothing_to_export"
    # Retry creates a linked job.
    j2 = client.post(f"/v1/jobs/{j1['id']}/retry", headers=H).json()
    assert j2["retry_of"] == j1["id"] and j2["counts"]["queued"] == 2
    # Simulate a crash: claim, process one item, then mark the heartbeat stale.
    job = worker.claim()
    with db.connect() as con:
        first = db.one(con, "SELECT ji.*, i.image_path, i.sha256 FROM job_items ji JOIN items i ON i.id=ji.source_item_id "
                            "WHERE job_id=? ORDER BY seq LIMIT 1", job["id"])
    with db.tx() as con:
        con.execute("UPDATE job_items SET status='running' WHERE id=?", (first["id"],))
        con.execute("UPDATE jobs SET heartbeat_at='2000-01-01T00:00:00.000000Z' WHERE id=?", (job["id"],))
    reclaimed = worker.claim()
    assert reclaimed["id"] == job["id"]
    worker.run_job(reclaimed)
    j2 = client.get(f"/v1/jobs/{j2['id']}", headers=H).json()
    assert j2["status"] == "succeeded" and j2["counts"]["edited"] == 2, j2


@pytest.mark.skipif(not RUN_EDITS, reason="needs the editor")
def test_edit_cap_keeps_originals_and_batch_reuses_preview(client):
    ds = client.post("/v1/datasets", json={"name": "Cap test"}, headers=H).json()
    rows = [r for r in fixture_rows(3) if r["magnetic_field_strength"] == 1.5][:3]
    for r in rows:
        f = {"file": (Path(r["image_path"]).name, npy(r["image_path"]), "application/octet-stream")}
        assert client.post(f"/v1/datasets/{ds['id']}/items", files=f, data={"metadata_json": meta(r)}, headers=H).status_code == 201
    val = client.post(f"/v1/datasets/{ds['id']}/validations", headers=H).json()
    plan = client.post(f"/v1/datasets/{ds['id']}/plans", headers=H, json=dict(
        validation_id=val["id"], recipe="augment", target={"field_strength_t": 3.0}, max_edits=1)).json()
    assert plan["counts"].get("edit") == 1 and plan["counts"].get("keep_original") == 2
    capped = client.get(f"/v1/plans/{plan['id']}/items", params={"action": "keep_original"}, headers=H).json()["items"]
    assert {i["reason"] for i in capped} == {"edit_cap"}
    edit_item = client.get(f"/v1/plans/{plan['id']}/items", params={"action": "edit"}, headers=H).json()["items"][0]
    prev = client.post("/v1/jobs", json={"plan_id": plan["id"], "mode": "preview", "item_id": edit_item["item_id"]}, headers=H).json()
    run_worker_once()
    prev_item = client.get(f"/v1/jobs/{prev['id']}/items", headers=H).json()["items"][0]
    batch = client.post("/v1/jobs", json={"plan_id": plan["id"], "mode": "batch"}, headers=H).json()
    run_worker_once()
    items = client.get(f"/v1/jobs/{batch['id']}/items", headers=H).json()["items"]
    assert sorted(i["status"] for i in items) == ["edited", "passed_through", "passed_through"]
    a = client.get(f"/v1/jobs/{prev['id']}/items/{prev_item['id']}/artifacts/edited_npy", headers=H).content
    edited = next(i for i in items if i["status"] == "edited")
    b = client.get(f"/v1/jobs/{batch['id']}/items/{edited['id']}/artifacts/edited_npy", headers=H).content
    assert a == b  # same seed, same model: the batch reused the preview's edit


@pytest.mark.skipif(not RUN_EDITS, reason="editor tests disabled")
def test_trace_matches_batch_and_demo_endpoint(client):
    from mrione import demo, engine
    meta, arrays = demo.bundle()
    case_id = next(iter(meta))
    c, img = meta[case_id], arrays[case_id]
    a = engine.edit_batch([img], [c["source"]], c["target"], c["preset_id"], [c["seed"]])[0]
    b, tr = engine.edit_trace(img, c["source"], c["target"], c["preset_id"], c["seed"])
    assert np.abs(a - b).max() == 0  # tracing draws no extra random numbers
    assert len(tr["forward"]) == 8 and tr["t"][0] == 100 and tr["t"][-1] == 0
    r = client.post("/v1/demo/edits", headers=H, json={"case_id": case_id, "seed": 7})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["cached"] is False and len(body["reverse"]) == len(tr["t"]) and len(body["readers"]) == 1
    assert body["readers"][0]["reader_id"] == "original_cnn" and body["guidance"] == 3.0
    again = client.post("/v1/demo/edits", headers=H, json={"case_id": case_id, "seed": 7}).json()
    assert again["cached"] is True and again["metrics"] == body["metrics"]
    assert client.post("/v1/demo/edits", headers=H, json={"case_id": "nope"}).status_code == 404
    assert client.post("/v1/demo/edits", json={"case_id": case_id}).status_code == 401


def test_live_detection_stream(client, monkeypatch):
    from mrione import detection, engine, tumour_detector

    source = detection.example("DET-01")
    scores = iter((0.2, 0.9))
    detector_inputs = []

    def score(image):
        detector_inputs.append(image)
        return next(scores), 0.8, imaging.to_png(image)

    def edit(images, sources, target, preset, seeds, *, progress, detection):
        assert len(detector_inputs) == 1 and detector_inputs[0] is images[0] is source.image
        assert sources == [source.source] and target == {"field_strength_t": 3.0}
        assert detection and preset == "fs_t100_w5" and seeds == [source.seed]
        progress(100, np.zeros((128, 128), dtype=np.uint8))
        progress(0, np.ones((128, 128), dtype=np.uint8))
        return [1 - images[0]]

    monkeypatch.setattr(detection, "ensure_ready", lambda: None)
    monkeypatch.setattr(tumour_detector, "score", score)
    monkeypatch.setattr(engine, "edit_batch", edit)
    route = "/v1/demo/detection"
    assert client.post(route, data={"case_id": "DET-01"}).status_code == 401
    assert client.post(route, headers=H).status_code == 422
    assert client.post(route, headers=H, data={"case_id": "missing"}).status_code == 404
    r = client.post(route, headers=H, data={"case_id": "DET-01"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/x-ndjson")
    assert "no-store" in r.headers["cache-control"]
    events = [json.loads(line) for line in r.iter_lines()]
    assert [e["type"] for e in events] == ["stage", "original", "stage", "frame", "frame", "stage", "completed"]
    assert [e["stage"] for e in events if e["type"] == "stage"] == ["original", "editing", "edited"]
    assert [e["t"] for e in events if e["type"] == "frame"] == [100, 0]
    assert events[1]["result"]["flagged"] is False and events[-1]["result"]["flagged"] is True
    assert events[1]["result"]["threshold"] == events[-1]["result"]["threshold"] == 0.8
    np.testing.assert_array_equal(detector_inputs[1], 1 - source.image)
