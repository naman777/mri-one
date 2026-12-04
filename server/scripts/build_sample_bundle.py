"""Build the saved Duke cohort bundle (run once on a machine with the full research data and a GPU).

Picks patients from the patient-level Duke split (train/validation/test), five slices each, and
precomputes the editor output for the opposite field strength with
the seed rule the service uses (seed 42 + item sequence). The bundle is then copied to the server
and loaded by seed_sample.py; jobs on these slices replay the saved outputs.

    python scripts/build_sample_bundle.py --out sample_bundle
"""
import argparse
import csv
import hashlib
import io
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config, engine  # noqa: E402

PER_SPLIT = {"train": 20, "validation": 6, "test": 6}
SLICES = 5


def npy_bytes(a):
    buf = io.BytesIO()
    np.save(buf, a.astype(np.float32), allow_pickle=False)
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "sample_bundle"))
    ap.add_argument("--batch", type=int, default=16)
    args = ap.parse_args()
    out = Path(args.out)
    (out / "images").mkdir(parents=True, exist_ok=True)
    (out / "replay").mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(42)
    rows = []
    for split, n_pat in PER_SPLIT.items():
        df = pd.read_csv(config.SPLITS_DIR / f"{'val' if split == 'validation' else split}.csv")
        df = df[df.foreground_fraction > .3]
        pats = df.groupby("patient_id").first().reset_index()
        pats["group"] = pats.manufacturer_label.astype(str) + pats.field_strength_label.astype(str)
        chosen = []
        for _, g in pats.groupby("group"):  # balance scanner groups as far as the split allows
            chosen += list(rng.permutation(g.patient_id.values))
        order = []
        groups = [list(rng.permutation(g.patient_id.values)) for _, g in pats.groupby("group")]
        while len(order) < n_pat and any(groups):
            for g in groups:
                if g and len(order) < n_pat:
                    order.append(g.pop())
        for pid in sorted(order):
            p = df[df.patient_id == pid].sort_values("instance_number")
            idx = np.linspace(0, len(p) - 1, SLICES + 2).round().astype(int)[1:-1]
            for _, r in p.iloc[idx].iterrows():
                rows.append(dict(r, split=split))
    print(f"{len(rows)} slices from {len({r['patient_id'] for r in rows})} patients")

    manifest = []
    for seq, r in enumerate(rows):
        img = np.load(config.RESEARCH_ROOT / r["image_path"].replace("\\", "/")).astype(np.float32)
        b = npy_bytes(img)
        name = f"{r['patient_id']}_{seq:03d}.npy"
        (out / "images" / name).write_bytes(b)
        manifest.append(dict(seq=seq, file=name, sha256=hashlib.sha256(b).hexdigest(), patient_key=r["patient_id"],
                             split=r["split"], sequence="ax t1", manufacturer="GE" if r["manufacturer_label"] == 0 else "Siemens",
                             field_strength_t=float(r["magnetic_field_strength"]), echo_time_ms=float(r["echo_time"])))
    with open(out / "cohort.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(manifest[0].keys()))
        w.writeheader()
        w.writerows(manifest)

    from mrione import replay
    config.REPLAY_DIR = out / "replay"
    preset = engine.DEFAULT_PRESET
    for field in engine.FIELD_STRENGTHS:
        todo = [m for m in manifest if m["field_strength_t"] == field]
        target = {"field_strength_t": 4.5 - field}
        for i in range(0, len(todo), args.batch):
            chunk = todo[i:i + args.batch]
            imgs = [np.load(out / "images" / m["file"]) for m in chunk]
            edited = engine.edit_batch(imgs, chunk, target, preset, [42 + m["seq"] for m in chunk])
            for m, result in zip(chunk, edited):
                replay.save(m["sha256"], target, preset, 42 + m["seq"], result)
            print(field, min(i + args.batch, len(todo)), "/", len(todo), flush=True)
    (out / "bundle.json").write_text(json.dumps(dict(model_version=engine.model_version(), slices=len(manifest),
                                                     patients=len({m['patient_key'] for m in manifest}),
                                                     per_split=PER_SPLIT, slices_per_patient=SLICES,
                                                     seed_rule="42 + seq"), indent=1))
    print("done", out)


if __name__ == "__main__":
    main()
