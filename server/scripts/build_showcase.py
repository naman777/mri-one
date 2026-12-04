"""Edit the whole Duke test split on both axes and record every reader's verdict (run on a GPU machine).

For each of the test slices (patient-level split, 16 patients) the service's editor requests the opposite
field strength (preset fs_t100_w5) and the opposite manufacturer (preset mfg_t300_w5), seed 42 + row index.
For every edit it stores the four readers' probabilities for the requested setting, before and after, plus
SSIM and mean absolute change. Results append to showcase_full/cases.csv, so the run can resume.

    python scripts/build_showcase.py                 # all slices, both axes
    python scripts/select_showcase.py                # rates with CIs + curated best cases -> showcase/
"""
import argparse
import csv
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config, engine  # noqa: E402

AXES = {
    "field_strength": ("fs_t100_w5", lambda m: {"field_strength_t": 1.5 if m["field_strength_t"] == 3.0 else 3.0}),
    "manufacturer": ("mfg_t300_w5", lambda m: {"manufacturer": "GE" if m["manufacturer"] == "Siemens" else "Siemens"}),
}
FIELDS = ["row", "patient_id", "axis", "source_manufacturer", "source_field_strength_t", "echo_time_ms", "target",
          "preset_id", "seed", "ssim", "mean_abs_change"] + [f"{r['id']}_{k}" for r in engine.READERS for k in ("before", "after")]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "showcase_full"))
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--limit", type=int)
    args = ap.parse_args()
    out = Path(args.out)
    (out / "edits").mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(config.SPLITS_DIR / "test.csv").reset_index(drop=True)
    if args.limit:
        df = df.iloc[: args.limit]
    path = out / "cases.csv"
    done = set()
    if path.exists():
        done = {(int(r["row"]), r["axis"]) for r in csv.DictReader(open(path))}
    new = not path.exists()
    fh = open(path, "a", newline="")
    w = csv.DictWriter(fh, fieldnames=FIELDS)
    if new:
        w.writeheader()
    research = config.RESEARCH_ROOT
    for axis, (preset_id, target_of) in AXES.items():
        todo = [i for i in range(len(df)) if (i, axis) not in done]
        t0 = time.time()
        for b in range(0, len(todo), args.batch):
            idx = todo[b: b + args.batch]
            imgs, srcs, targets = [], [], []
            for i in idx:
                r = df.iloc[i]
                imgs.append(np.load(research / r.image_path.replace("\\", "/")).astype(np.float32))
                srcs.append(dict(manufacturer="Siemens" if r.manufacturer_label == 1 else "GE",
                                 field_strength_t=3.0 if r.field_strength_label == 1 else 1.5, echo_time_ms=float(r.echo_time)))
                targets.append(target_of(srcs[-1]))
            # One target per call (edit_batch takes one target); split the batch by target.
            edited = [None] * len(idx)
            for tgt in {tuple(t.items()) for t in targets}:
                sel = [k for k, t in enumerate(targets) if tuple(t.items()) == tgt]
                outs = engine.edit_batch([imgs[k] for k in sel], [srcs[k] for k in sel], dict(tgt), preset_id,
                                         [42 + idx[k] for k in sel])
                for k, o in zip(sel, outs):
                    edited[k] = o
            for k, i in enumerate(idx):
                np.save(out / "edits" / f"{i:04d}_{axis}.npy", edited[k].astype(np.float16))
                v = engine.verdicts(imgs[k], edited[k], targets[k])
                m = engine.metrics(imgs[k], edited[k])
                row = dict(row=i, patient_id=df.iloc[i].patient_id, axis=axis, source_manufacturer=srcs[k]["manufacturer"],
                           source_field_strength_t=srcs[k]["field_strength_t"], echo_time_ms=srcs[k]["echo_time_ms"],
                           target=list(targets[k].values())[0], preset_id=preset_id, seed=42 + i, **m)
                for x in v:
                    row[f"{x['reader_id']}_before"], row[f"{x['reader_id']}_after"] = x["source_score"], x["edited_score"]
                w.writerow(row)
            fh.flush()
            n = b + len(idx)
            print(f"{axis} {n}/{len(todo)}  {(time.time() - t0) / n:.2f}s/slice", flush=True)
    fh.close()


if __name__ == "__main__":
    main()
