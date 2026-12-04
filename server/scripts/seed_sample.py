"""Load the saved Duke cohort into a workspace and run one saved batch so the app opens with a finished example.

    python scripts/seed_sample.py --bundle sample_bundle [--workspace public] [--workspace team]

Idempotent: a workspace that already has the sample dataset is skipped. Replay files are copied
into the service's replay store. Requires the worker logic in-process (no separate worker needed).
"""
import argparse
import csv
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config, db, engine, services, worker  # noqa: E402

NAME = "Duke breast MRI · saved cohort"


def seed(bundle: Path, ws: str) -> None:
    with db.connect() as con:
        if con.execute("SELECT 1 FROM datasets WHERE workspace=? AND sample=1", (ws,)).fetchone():
            print(f"{ws}: sample already present")
            return
        # A run that stopped part-way leaves an unmarked dataset with the sample name: remove it and start again.
        leftovers = [r[0] for r in con.execute("SELECT id FROM datasets WHERE workspace=? AND sample=0 AND name=?", (ws, NAME))]
    for ds_id in leftovers:
        services.delete_dataset(ws, ds_id)
    rows = list(csv.DictReader(open(bundle / "cohort.csv")))
    info = json.loads((bundle / "bundle.json").read_text())
    matching_model = info["model_version"] == engine.model_version()
    ds = services.create_dataset(ws, NAME, sample=False, description=(
        f"{info['patients']} patients, {info['slices']} axial T1 slices from the public Duke Breast Cancer MRI collection "
        "(TCIA), with their patient-level research split."))
    for r in sorted(rows, key=lambda r: int(r["seq"])):
        meta = {k: r[k] for k in ("sequence", "manufacturer", "field_strength_t", "echo_time_ms", "patient_key", "split")}
        services.add_item(ws, ds["id"], (bundle / "images" / r["file"]).read_bytes(), r["file"], meta)
    v = services.validate(ws, ds["id"])
    plan = services.create_plan(ws, ds["id"], dict(validation_id=v["id"], recipe="augment",
                                                   target={"field_strength_t": 3.0}, max_edits=None if matching_model else 1))
    job = services.create_job(ws, dict(plan_id=plan["id"], mode="batch"), source="seed")
    while True:
        claimed = worker.claim()
        if not claimed:
            break
        worker.run_job(claimed)
    with db.tx() as con:
        con.execute("UPDATE datasets SET sample=1 WHERE id=?", (ds["id"],))
    print(f"{ws}: dataset {ds['id']}, job {job['id']} ->", services.read_job(ws, job["id"])["status"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bundle", default=str(Path(__file__).resolve().parents[1] / "sample_bundle"))
    ap.add_argument("--workspace", action="append")
    args = ap.parse_args()
    bundle = Path(args.bundle)
    db.init()
    src = bundle / "replay"
    n = 0
    for f in src.rglob("*.npy"):
        dest = config.REPLAY_DIR / f.relative_to(src)
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(f, dest)
            n += 1
    print(f"copied {n} replay files")
    for ws in args.workspace or [config.PUBLIC_WORKSPACE] + sorted(set(config.TOKENS.values()) - {config.PUBLIC_WORKSPACE}):
        seed(bundle, ws)


if __name__ == "__main__":
    main()
