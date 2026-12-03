"""Edit strength sweep: how far the slice moves, and how often the readers accept the edit, as the noise level t grows.

Slice set: the paper's evaluation protocol, 100 test slices from select_diverse_examples(test_df, 100, seed=42)
(at most 10 per patient, all 16 test patients), seed 42 + index. Each slice is edited to the opposite field
strength and to the opposite manufacturer at t in TS, guidance w = 5, with the service's editor
(epoch-110 EMA). For every edit: SSIM and mean absolute change to the source, and the four readers'
probability of the requested setting. Rates get 95% bootstrap intervals (10,000 resamples, slice-level and
patient-clustered, seed 42), as in select_showcase.py.

Two example slices (best cases FS-0299 and MF-0859, their gallery seeds) are also edited at every t, for
the slider on the landing page.

Writes:
  strength_sweep/sweep.csv               one row per slice, axis and t
  web/src/data/strength-sweep.json       per-t medians and rates with CIs, plus the example frames' scores
  web/public/sweep/<case>_t<t>_{b,d}.png  example edit and signed difference at each t (source: showcase/<case>_a.png)

    python -m modal run modal/sweep_editor.py            # edits on Modal T4s (from the repo root), ~10 min
    python scripts/build_strength_sweep.py --from-edits  # readers, metrics, statistics and images, locally
    python scripts/build_strength_sweep.py               # everything locally instead (hours on a laptop GPU)

The example slices are edited in the same tasks as the 100-slice set (their own seeds), so the example and the
statistics come from the same run.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from mrione import config, engine, imaging  # noqa: E402
from select_showcase import boot  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "strength_sweep"
WEB = ROOT.parent / "web"
TS = [25, 50, 100, 150, 200, 300, 400, 500]
W = 5.0
IND = [r["id"] for r in engine.READERS if r["independent"]]
EXAMPLES = ["FS-0299", "MF-0859"]
OPERATING = {"field_strength": 100, "manufacturer": 300}


def select_diverse_examples(df, n_examples, max_per_patient=10, seed=42):
    """Copy of scripts/run_explainability_batch.py:select_diverse_examples in the research repo."""
    shuffled = df.sample(frac=1.0, random_state=seed).reset_index(drop=True)
    selected, counts = [], {}
    for _, row in shuffled.iterrows():
        if counts.get(row.patient_id, 0) >= max_per_patient:
            continue
        selected.append(row)
        counts[row.patient_id] = counts.get(row.patient_id, 0) + 1
        if len(selected) >= n_examples:
            break
    return pd.DataFrame(selected).reset_index(drop=True)


def source_of(r):
    return dict(manufacturer="Siemens" if r.manufacturer_label == 1 else "GE",
                field_strength_t=3.0 if r.field_strength_label == 1 else 1.5, echo_time_ms=float(r.echo_time))


def target_of(axis, s):
    if axis == "field_strength":
        return {"field_strength_t": 1.5 if s["field_strength_t"] == 3.0 else 3.0}
    return {"manufacturer": "GE" if s["manufacturer"] == "Siemens" else "Siemens"}


def edit(imgs, srcs, tgts, t, seeds):
    labels = [engine.target_labels(s, g) for s, g in zip(srcs, tgts)]
    return engine.sample(engine.editor(), imgs, [l[0] for l in labels], [l[1] for l in labels],
                         [engine.echo_norm(s["echo_time_ms"]) for s in srcs], t, W, seeds)


def scores(imgs, tgts):
    """Each reader's probability of the requested setting, per image."""
    probs = engine.read_scanner(imgs)
    out = []
    for k, g in enumerate(tgts):
        key, pos = (("p_siemens", g["manufacturer"] == "Siemens") if "manufacturer" in g
                    else ("p_3t", float(g["field_strength_t"]) == 3.0))
        out.append({r: (probs[r][key][k] if pos else 1 - probs[r][key][k]) for r in probs})
    return out


def load_set():
    test = pd.read_csv(config.SPLITS_DIR / "test.csv").reset_index(drop=True)
    sel = select_diverse_examples(test, 100, seed=42)
    imgs = [np.load(config.RESEARCH_ROOT / r.image_path.replace("\\", "/")).astype(np.float32) for r in sel.itertuples()]
    srcs = [source_of(r) for r in sel.itertuples()]
    cases = {c["id"]: c for c in json.loads((WEB / "src" / "data" / "showcase-cases.json").read_text(encoding="utf-8"))}
    ex = {}
    for cid in EXAMPLES:
        c = cases[cid]
        r = test.iloc[int(c["test_row"])]
        ex[c["axis"]] = dict(case=c, image=np.load(config.RESEARCH_ROOT / r.image_path.replace("\\", "/")).astype(np.float32),
                             source=source_of(r))
    return sel, imgs, srcs, ex


def prepare_tasks(chunk=50):
    """One task per (axis, t, chunk of slices). The first chunk of each (axis, t) also carries the example slice."""
    sel, imgs, srcs, ex = load_set()
    tasks = []
    for axis in OPERATING:
        for t in TS:
            for b in range(0, len(sel), chunk):
                idx = list(range(b, min(b + chunk, len(sel))))
                ims, ss, seeds, keys = [imgs[i] for i in idx], [srcs[i] for i in idx], [42 + i for i in idx], list(idx)
                if b == 0:
                    ims.append(ex[axis]["image"]); ss.append(ex[axis]["source"])
                    seeds.append(int(ex[axis]["case"]["seed"])); keys.append("EX")
                labels = [engine.target_labels(s, target_of(axis, s)) for s in ss]
                tasks.append(dict(key=(axis, t, b), items=keys, images=np.stack(ims), mfg=[l[0] for l in labels],
                                  fs=[l[1] for l in labels], echo=[engine.echo_norm(s["echo_time_ms"]) for s in ss],
                                  t=t, w=W, seeds=seeds))
    return tasks


def local_edits(batch):
    """Run the same tasks on the local GPU (slow on a laptop)."""
    results = {}
    for task in prepare_tasks(batch):
        t0 = time.time()
        results[task["key"]] = engine.sample(engine.editor(), list(task["images"]), task["mfg"], task["fs"], task["echo"],
                                             task["t"], task["w"], task["seeds"])
        print(task["key"], f"{time.time() - t0:.0f}s", flush=True)
    return dict(results=results, model_versions=[engine.model_version()])


def score(edits):
    """Readers and metrics for every edit; returns the per-edit rows and the example frames' arrays."""
    sel, imgs, srcs, ex = load_set()
    if edits["model_versions"] != [engine.model_version()]:
        raise SystemExit(f"edits came from {edits['model_versions']}, expected {engine.model_version()}")
    tasks = {t["key"]: t for t in prepare_tasks()}
    rows, ex_out = [], {}
    for axis in OPERATING:
        tgts = [target_of(axis, s) for s in srcs]
        before = scores(imgs, tgts)
        for key, outs in edits["results"].items():
            if key[0] != axis:
                continue
            t = key[1]
            for item, out in zip(tasks[key]["items"], outs):
                out = np.asarray(out, np.float32)
                if item == "EX":
                    ex_out[(axis, t)] = out
                    continue
                i = int(item)
                sc = scores([out], [tgts[i]])[0]
                row = dict(idx=i, patient_id=sel.patient_id[i], axis=axis, t=t, seed=42 + i,
                           target=list(tgts[i].values())[0], **engine.metrics(imgs[i], out))
                for r in sc:
                    row[f"{r}_before"], row[f"{r}_after"] = round(before[i][r], 4), round(sc[r], 4)
                rows.append(row)
    OUT.mkdir(exist_ok=True)
    pd.DataFrame(rows).sort_values(["axis", "t", "idx"]).to_csv(OUT / "sweep.csv", index=False)
    return ex, ex_out


def summarise():
    df = pd.read_csv(OUT / "sweep.csv").drop_duplicates(["idx", "axis", "t"], keep="last")
    rng = np.random.default_rng(42)
    votes = np.stack([df[f"{r}_after"].values >= .5 for r in IND], 1).sum(1)
    df["maj"] = votes >= 2
    df["cnn_ok"] = df["original_cnn_after"] >= .5
    res = dict(model_version=engine.model_version(), guidance=W, ts=TS, operating=OPERATING, bootstrap=dict(resamples=10_000, seed=42),
               set=("100 test slices chosen by the paper's evaluation rule (select_diverse_examples, seed 42; at most 10 "
                    "per patient, all 16 test patients), seed 42 + index"),
               slices=int(df.idx.nunique()), patients=int(df.patient_id.nunique()), axes={}, examples={})
    for axis, g in df.groupby("axis"):
        pts = []
        for t, h in g.groupby("t"):
            grp = h.patient_id.values
            pts.append(dict(t=int(t), n=len(h), ssim_median=round(float(h.ssim.median()), 4),
                            ssim_q25=round(float(h.ssim.quantile(.25)), 4), ssim_q75=round(float(h.ssim.quantile(.75)), 4),
                            mean_abs_change_median=round(float(h.mean_abs_change.median()), 4),
                            original_cnn=boot(h.cnn_ok.values.astype(float), grp, rng),
                            independent_majority=boot(h.maj.values.astype(float), grp, rng)))
        res["axes"][axis] = sorted(pts, key=lambda p: p["t"])
    return res


def examples(res, ex, ex_out):
    out_img = WEB / "public" / "sweep"
    out_img.mkdir(parents=True, exist_ok=True)
    for old in out_img.glob("*.png"):
        old.unlink()
    for axis, e in ex.items():
        c, img, g = e["case"], e["image"], target_of(axis, e["source"])
        frames = []
        for t in TS:
            ed = ex_out[(axis, t)]
            sc = scores([ed], [g])[0]
            cid = c["id"]
            (out_img / f"{cid}_t{t}_b.png").write_bytes(imaging.to_png(ed))
            (out_img / f"{cid}_t{t}_d.png").write_bytes(imaging.diff_png(img, ed))
            frames.append(dict(t=t, **engine.metrics(img, ed), original_cnn=round(sc["original_cnn"], 3),
                               independent=[round(sc[k], 3) for k in IND],
                               b=f"/sweep/{cid}_t{t}_b.png", d=f"/sweep/{cid}_t{t}_d.png"))
        res["examples"][axis] = dict(case_id=c["id"], direction=c["direction"], seed=int(c["seed"]),
                                     source=c["images"]["a"], frames=frames)


def main():
    import argparse
    import pickle
    ap = argparse.ArgumentParser()
    ap.add_argument("--from-edits", action="store_true", help="use strength_sweep/edits.pkl from modal/sweep_editor.py")
    ap.add_argument("--batch", type=int, default=25)
    args = ap.parse_args()
    edits = pickle.loads((OUT / "edits.pkl").read_bytes()) if args.from_edits else local_edits(args.batch)
    ex, ex_out = score(edits)
    res = summarise()
    res["compute"] = "Modal T4 GPUs (modal/sweep_editor.py)" if args.from_edits else "local GPU"
    examples(res, ex, ex_out)
    (WEB / "src" / "data" / "strength-sweep.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    for axis, pts in res["axes"].items():
        for p in pts:
            print(axis, p["t"], "ssim", p["ssim_median"], "cnn", p["original_cnn"]["rate"], "maj",
                  p["independent_majority"]["rate"], p["independent_majority"]["ci_patient"])


if __name__ == "__main__":
    main()
