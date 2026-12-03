"""Bundle the exact preprocessed inputs for the published detection examples.

Run with `python scripts/build_detection_bundle.py` from server/. The two source
artifacts are the study's demo_cases.csv and the published detection-demo.json.
"""
import csv
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config  # noqa: E402


def main():
    showcase = config.REPO_DIR / "web/src/data/detection-demo.json"
    cases = json.loads(showcase.read_text(encoding="utf-8"))["cases"]
    study = config.RESEARCH_ROOT / "reports/v32_detection_demo/summary/demo_cases.csv"
    out = config.SERVER_DIR / "detection_bundle"
    arrays, metadata = {}, []
    with study.open(newline="", encoding="utf-8") as rows:
        for case, row in zip(cases, csv.DictReader(rows), strict=True):
            if (case["patient"], case["split"], case["seed"]) != (row["patient_id"], row["split"], 42 + int(row["row"])):
                raise ValueError(f"The study row does not match showcase case {case['id']}")
            cid = case["id"]
            arrays[cid] = np.load(config.RESEARCH_ROOT / row["image_path"].replace("\\", "/"), allow_pickle=False).astype(np.float32)
            source = dict(manufacturer=case["scanner"], field_strength_t=float(case["source_field"].split()[0]),
                          echo_time_ms=float(row["echo_time_ms"]))
            metadata.append(dict(id=cid, source=source, seed=case["seed"]))
    out.mkdir(exist_ok=True)
    np.savez_compressed(out / "sources.npz", **arrays)
    (out / "cases.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"Bundled {len(metadata)} original slices in {out}")


if __name__ == "__main__":
    main()
