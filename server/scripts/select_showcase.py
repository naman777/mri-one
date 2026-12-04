"""Rates with confidence intervals and the curated best cases, from showcase_full/cases.csv.

Writes:
  showcase_full/summary.json                 every number shown on the landing and best-cases pages
  web/src/data/showcase-summary.json         same file, imported by the web app at build time
  web/src/data/showcase-cases.json           the curated cases with reader scores
  web/public/showcase/<id>_{a,b,d,s}.png     source, edit, signed difference, 1 - local SSIM (384 px)

Rates are per axis over every edited test slice. "Independent majority" = at least 2 of the 3 held-out
ResNet-18 judges call the edited slice the requested setting. 95% intervals: 10,000 bootstrap resamples,
slice-level and patient-clustered (patients resampled with replacement).

Best-case rule (stated on the page): all three independent judges and the original predictor call the edit
the requested setting; at least two independent judges called the source its own setting; ranked by SSIM to the
source (most structure kept first), then mean independent-judge gain; at most 2 slices per patient; up to 8 per
direction.
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config, engine, imaging  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
FULL = ROOT / "showcase_full"
WEB = ROOT.parent / "web"
IND = [r["id"] for r in engine.READERS if r["independent"]]
B = 10_000
PER_DIRECTION = 8
PER_PATIENT = 2


def boot(values: np.ndarray, groups: np.ndarray, rng) -> dict:
    rate = float(values.mean())
    n = len(values)
    sl = values[rng.integers(0, n, size=(B, n))].mean(axis=1)
    pats = np.unique(groups)
    sums = np.array([values[groups == p].sum() for p in pats])
    cnts = np.array([(groups == p).sum() for p in pats])
    pick = rng.integers(0, len(pats), size=(B, len(pats)))
    cl = sums[pick].sum(axis=1) / cnts[pick].sum(axis=1)
    return dict(rate=round(rate, 4), k=int(values.sum()), n=n,
                ci_slice=[round(float(np.percentile(sl, 2.5)), 4), round(float(np.percentile(sl, 97.5)), 4)],
                ci_patient=[round(float(np.percentile(cl, 2.5)), 4), round(float(np.percentile(cl, 97.5)), 4)])


def fmt_setting(axis, value):
    return f"{float(value):.1f} T" if axis == "field_strength" else str(value)


def main():
    df = pd.read_csv(FULL / "cases.csv").drop_duplicates(["row", "axis"], keep="last")
    test = pd.read_csv(config.SPLITS_DIR / "test.csv").reset_index(drop=True)
    rng = np.random.default_rng(42)
    after = np.stack([df[f"{r}_after"].values for r in IND], 1)
    before = np.stack([df[f"{r}_before"].values for r in IND], 1)
    df["ind_votes"] = (after >= .5).sum(1)
    df["ind_src_ok"] = (before < .5).sum(1)
    df["ind_gain"] = (after - before).mean(1)
    df["cnn_ok"] = df["original_cnn_after"] >= .5
    df["maj"] = df["ind_votes"] >= 2
    df["source_setting"] = np.where(df.axis == "field_strength", df.source_field_strength_t.map(lambda v: f"{v:.1f} T"),
                                    df.source_manufacturer)
    df["target_setting"] = [fmt_setting(a, t) for a, t in zip(df.axis, df.target)]
    df["direction"] = df.source_setting + " → " + df.target_setting

    summary = dict(ready=True, set="Duke Breast Cancer MRI, axial T1, patient-level test split",
                   slices=int(df.row.nunique()), patients=int(df.patient_id.nunique()), model_version=engine.model_version(),
                   bootstrap=dict(resamples=B, seed=42), axes={}, directions={},
                   selection_rule=("All three independent judges and the original predictor call the edit the requested setting; "
                                   "at least two independent judges called the source its own setting; ranked by SSIM to the "
                                   "source (most structure kept first), then mean independent-judge gain; at most 2 slices per "
                                   "patient, up to 8 per direction."))
    for axis, g in df.groupby("axis"):
        grp = g.patient_id.values
        summary["axes"][axis] = dict(
            n=len(g), patients=int(g.patient_id.nunique()), preset_id=g.preset_id.iloc[0],
            original_cnn=boot(g.cnn_ok.values.astype(float), grp, rng),
            independent_majority=boot(g.maj.values.astype(float), grp, rng),
            independent_all=boot((g.ind_votes == 3).values.astype(float), grp, rng),
            per_judge={r: boot((g[f"{r}_after"] >= .5).values.astype(float), grp, rng) for r in IND},
            ssim_median=round(float(g.ssim.median()), 4), mean_abs_change_median=round(float(g.mean_abs_change.median()), 4))
    for d, g in df.groupby("direction"):
        rule = (g.ind_votes == 3) & g.cnn_ok & (g.ind_src_ok >= 2)
        summary["directions"][d] = dict(n=len(g), passing_rule=int(rule.sum()),
                                        passing_ssim_max=round(float(g[rule].ssim.max()), 3) if rule.any() else None,
                                        ssim_median=round(float(g.ssim.median()), 3))

    rule = (df.ind_votes == 3) & df.cnn_ok & (df.ind_src_ok >= 2)
    pool = df[rule].sort_values(["ssim", "ind_gain"], ascending=False)
    chosen = []
    for d, g in pool.groupby("direction", sort=False):
        per_pat = {}
        for _, r in g.iterrows():
            if per_pat.get(r.patient_id, 0) >= PER_PATIENT:
                continue
            per_pat[r.patient_id] = per_pat.get(r.patient_id, 0) + 1
            chosen.append(r)
            if sum(per_pat.values()) >= PER_DIRECTION:
                break
    out_img = WEB / "public" / "showcase"
    out_img.mkdir(parents=True, exist_ok=True)
    for old in out_img.glob("*.png"):
        old.unlink()
    readers = {r["id"]: r for r in engine.READERS}
    cases = []
    for rank, r in enumerate(sorted(chosen, key=lambda r: (r.axis, r.direction, -r.ssim))):
        i = int(r.row)
        src = np.load(config.RESEARCH_ROOT / test.iloc[i].image_path.replace("\\", "/")).astype(np.float32)
        ed = np.load(FULL / "edits" / f"{i:04d}_{r.axis}.npy").astype(np.float32)
        cid = f"{'FS' if r.axis == 'field_strength' else 'MF'}-{i:04d}"
        (out_img / f"{cid}_a.png").write_bytes(imaging.to_png(src))
        (out_img / f"{cid}_b.png").write_bytes(imaging.to_png(ed))
        (out_img / f"{cid}_d.png").write_bytes(imaging.diff_png(src, ed))
        (out_img / f"{cid}_s.png").write_bytes(imaging.ssim_png(src, ed))
        cases.append(dict(
            id=cid, axis=r.axis, direction=r.direction, label=f"{r.target_setting} requested",
            source=f"{r.source_manufacturer} · {r.source_field_strength_t:.1f} T", target=r.target_setting,
            patient=r.patient_id, test_row=i, seed=int(r.seed), preset_id=r.preset_id,
            ssim=round(float(r.ssim), 3), mean_abs_change=round(float(r.mean_abs_change), 4),
            readers=[dict(id=k, name=readers[k]["name"], independent=readers[k]["independent"],
                          before=round(float(r[f"{k}_before"]), 3), after=round(float(r[f"{k}_after"]), 3))
                     for k in ["original_cnn"] + IND],
            images=dict(a=f"/showcase/{cid}_a.png", b=f"/showcase/{cid}_b.png", d=f"/showcase/{cid}_d.png",
                        s=f"/showcase/{cid}_s.png")))
    summary["cases"] = len(cases)
    (FULL / "summary.json").write_text(json.dumps(summary, indent=1))
    (FULL / "selected_cases.json").write_text(json.dumps(cases, indent=1))
    (WEB / "src" / "data" / "showcase-summary.json").write_text(json.dumps(summary, indent=1))
    (WEB / "src" / "data" / "showcase-cases.json").write_text(json.dumps(cases, indent=1))
    print(json.dumps({k: v for k, v in summary.items() if k in ("slices", "patients", "directions", "cases")}, indent=1))
    for a, s in summary["axes"].items():
        print(a, "cnn", s["original_cnn"]["rate"], s["original_cnn"]["ci_patient"], "maj", s["independent_majority"]["rate"],
              s["independent_majority"]["ci_patient"], "ssim", s["ssim_median"])


if __name__ == "__main__":
    main()
