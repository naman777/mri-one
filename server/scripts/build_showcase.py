"""Build the field-strength gallery and figures from the revised Duke study.

Run from server/ with "python scripts/build_showcase.py". Only the illustrative
noise frames require model inference. The gallery and cohort results use the
archived Phase 12 records. The revised paper’s Table 5 rows are taken from the real ablation JSON.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

SERVER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER))
from mrione import config, engine, imaging  # noqa: E402

WEB = SERVER.parent / "web"
REPORTS = config.RESEARCH_ROOT / "reports"
RUN = REPORTS / "phase12/field_strength"
FEATURED = "example_093"
# Settings printed in Table 5 of revised_paper_v2.pdf.
SWEEP_SETTINGS = [(50, 1), (50, 3), (50, 5), (100, 3), (100, 5), (200, 5), (300, 5)]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def measures(rows):
    ssim = rows.global_ssim.mean()
    mad = rows.mean_abs_diff.mean()
    gain = rows.fs_gain.mean()
    hit = rows.fs_hit.mean()
    stability = rows.mfg_stable.mean()
    normalised_gain = (gain + 1) / 2
    return dict(ssim=ssim, mad=mad, gain=gain, hits=int(rows.fs_hit.sum()),
                cqs=(ssim + normalised_gain + stability) / 3,
                cadi=hit * gain / mad if mad > 0 else None)


def image_pair(row):
    path = row.image_path.replace(chr(92), "/")
    return np.load(config.RESEARCH_ROOT / path), np.load(RUN / "counterfactuals" / f"{row.example_id}_counterfactual.npy")


def put_image(folder, filename, data):
    path = WEB / "public" / folder / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return f"/{folder}/{filename}"


def case_data(row, source):
    metrics = read(RUN / "metrics" / f"{row.example_id}_metrics.json")["predictor_gain"]
    idx = int(row.example_id.split("_")[-1])
    return dict(id=f"FS-P{idx:03}", source=f"{source.magnetic_field_strength:.1f} T",
                target=f"{4.5 - source.magnetic_field_strength:.1f} T",
                test_row=int(source.name), patient=row.patient_id, seed=42 + idx,
                preset_id=engine.DEFAULT_PRESET, ssim=row.global_ssim, mean_abs_change=row.mean_abs_diff,
                predictor=dict(before=metrics["before_fs_target_prob"], after=metrics["after_fs_target_prob"]))


def build_hero_stack(test, row, source, seed):
    series = test[(test.patient_id == source.patient_id) & (test.field_strength_label == source.field_strength_label)]
    series = series.sort_values("instance_number")
    center = list(series.index).index(source.name)
    start = max(0, min(center - 12, len(series) - 24))
    selected = series.iloc[start:start + 24]
    if len(selected) != 24:
        raise ValueError("The featured axial series needs at least 24 slices.")
    _, archived = image_pair(row)
    editor = engine.editor()
    from tqdm import tqdm
    for i, item in enumerate(tqdm(selected.itertuples(), total=len(selected), desc="Hero stack")):
        path = item.image_path.replace(chr(92), "/")
        a = np.load(config.RESEARCH_ROOT / path)
        b = archived if item.Index == source.name else editor.generate_counterfactual(
            a, int(item.manufacturer_label), 1 - int(item.field_strength_label), float(item.echo_time_norm),
            edit_timestep=100, guidance_scale=3.0, seed=seed,
        )["generated_01"]
        put_image("landing", f"s{i:02}a.png", imaging.to_png(a))
        put_image("landing", f"s{i:02}b.png", imaging.to_png(b))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hero", action="store_true", help="also regenerate the 24-slice hero volume")
    args = parser.parse_args()
    results = pd.read_csv(RUN / "field_strength_results.csv")
    test = pd.read_csv(config.SPLITS_DIR / "test.csv")
    index = {path.replace(chr(92), "/"): i for i, path in enumerate(test.image_path)}
    by_id = results.set_index("example_id", drop=False)
    def source_row(row):
        return test.iloc[index[row.image_path.replace(chr(92), "/")]]
    eligible = results[results.fs_hit & (results.fs_gain > .5)].sort_values("global_ssim", ascending=False)
    cases = []
    candidates = pd.concat([by_id.loc[[FEATURED]], eligible]).drop_duplicates("example_id")
    for field in engine.FIELD_STRENGTHS:
        per_patient = {}
        direction_count = 0
        for row in candidates.itertuples():
            src = source_row(row)
            if src.magnetic_field_strength != field or per_patient.get(row.patient_id, 0) >= 2:
                continue
            c = case_data(row, src)
            a, b = image_pair(row)
            c["direction"] = f"{c['source']} → {c['target']}"
            c["images"] = {key: put_image("showcase", f"{c['id']}_{key}.png", png) for key, png in (
                ("a", imaging.to_png(a)), ("b", imaging.to_png(b)), ("d", imaging.diff_png(a, b)),
                ("s", imaging.ssim_png(a, b)))}
            cases.append(c)
            per_patient[row.patient_id] = per_patient.get(row.patient_id, 0) + 1
            direction_count += 1
            if direction_count == 8:
                break
    cases.sort(key=lambda c: c["id"] != case_data(by_id.loc[FEATURED], source_row(by_id.loc[FEATURED]))["id"])
    write(WEB / "src/data/showcase-cases.json", cases)

    base = pd.read_csv(REPORTS / "phase12/baselines/baseline_results.csv")
    base = base[base.control == "field_strength"]
    cohort = measures(results)
    # Resample patients while keeping all selected slices within each sampled cluster.
    clusters = results.groupby("patient_id")["fs_hit"].agg(["sum", "count"]).to_numpy()
    draws = clusters[np.random.default_rng(42).integers(len(clusters), size=(10_000, len(clusters)))].sum(axis=1)
    ci = np.quantile(draws[:, 0] / draws[:, 1], [.025, .975]).tolist()
    predictor = read(REPORTS / "predictor/ax_t1_128/test_eval/metrics.json")
    distances = next(x for x in read(REPORTS / "phase12/fid_mmd/fid_mmd_results.json") if x["control"] == "field_strength")
    summary = read(RUN / "field_strength_summary.json")
    cohort_report = read(REPORTS / "preprocessing/ax_t1_128/split_sanity_report.json")
    splits = cohort_report["splits"]
    split_summary = [dict(name=label, slices=splits[key]["num_images"], patients=splits[key]["num_patients"])
                     for key, label in (("train", "Training"), ("val", "Validation"), ("test", "Test"))]
    counts = {field: sum(s["field_strength_counts"].get(field, 0) for s in splits.values())
              for field in ("1.5T", "3.0T")}
    write(WEB / "src/data/field-strength-study.json", dict(
        count=len(results), patients=len(clusters), timestep=summary["edit_timestep"], guidance=summary["guidance_scale"],
        **cohort, ci=ci, ssimSd=summary["ssim_std"], stability=summary["mfg_stability_rate"],
        frechet=distances["fid"], mmd=distances["mmd"], acquiredAccuracy=predictor["field_strength_accuracy"],
        acquiredCount=predictor["num_samples"],
        baselines={name: measures(group) for name, group in base.groupby("baseline")},
        cohort=dict(slices=cohort_report["processed_metadata_rows"], patients=sum(s["patients"] for s in split_summary),
                    splits=split_summary, acquired15=counts["1.5T"], acquired30=counts["3.0T"]),
    ))

    row = by_id.loc[FEATURED]
    src = source_row(row)
    case = case_data(row, src)
    if args.hero:
        build_hero_stack(test, row, src, case["seed"])
    a, archived = image_pair(row)
    source = put_image("sweep", f"{case['id']}_a.png", imaging.to_png(a))
    frames = []
    ablation = {(p["edit_timestep"], p["guidance_scale"]): p
                for p in read(REPORTS / "phase12/ablation/ablation_results.json")}
    for t, w in SWEEP_SETTINGS:
        p = ablation[t, w]
        ssim, mad, gain, seconds = (p[key] for key in ("ssim_mean", "mad_mean", "fs_gain_mean", "mean_time_per_example_s"))
        hits = round(p["n_examples"] * p["fs_hit_rate"])
        if (t, w) == (100, 3):
            b = archived
            probability = case["predictor"]["after"]
            frame_ssim = case["ssim"]
        else:
            b = engine.editor().generate_counterfactual(
                a, int(src.manufacturer_label), 1 - int(src.field_strength_label), float(src.echo_time_norm),
                edit_timestep=t, guidance_scale=w, seed=case["seed"],
            )["generated_01"]
            probability = engine.field_probabilities([b])[0][1 - int(src.field_strength_label)]
            frame_ssim = engine.metrics(a, b)["ssim"]
        name = f"{case['id']}_t{t}_w{w}"
        frames.append(dict(t=t, w=w, ssim=ssim, mad=mad, gain=gain, hits=hits, seconds=seconds,
                           example=dict(ssim=frame_ssim, probability=probability,
                                        edit=put_image("sweep", f"{name}_b.png", imaging.to_png(b)),
                                        diff=put_image("sweep", f"{name}_d.png", imaging.diff_png(a, b)))))
        print(f"{name} example SSIM {frame_ssim:.3f}", flush=True)
    write(WEB / "src/data/strength-sweep.json", dict(
        count=p["n_examples"], caseId=case["id"], direction=f"{case['source']} → {case['target']}",
        seed=case["seed"], source=source, frames=frames,
    ))


if __name__ == "__main__":
    main()
