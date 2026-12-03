"""Source slices for the landing-page live edit: the curated best cases (web/src/data/showcase-cases.json).

Writes server/demo_bundle/{cases.json, sources.npz}: each case's preprocessed source slice (float32, 128x128),
its scanner metadata (manufacturer, field strength, echo time from the split CSV), the requested target, the
preset and the seed used for the best-cases gallery. The server needs only this bundle, not the research data.

    python scripts/build_demo_bundle.py        # run after select_showcase.py
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mrione import config  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT.parent / "web"
OUT = ROOT / "demo_bundle"


def main():
    cases = json.loads((WEB / "src" / "data" / "showcase-cases.json").read_text(encoding="utf-8"))
    test = pd.read_csv(config.SPLITS_DIR / "test.csv").reset_index(drop=True)
    OUT.mkdir(exist_ok=True)
    arrays, meta = {}, []
    for c in cases:
        r = test.iloc[int(c["test_row"])]
        arrays[c["id"]] = np.load(config.RESEARCH_ROOT / r.image_path.replace("\\", "/")).astype(np.float32)
        source = dict(manufacturer="Siemens" if r.manufacturer_label == 1 else "GE",
                      field_strength_t=3.0 if r.field_strength_label == 1 else 1.5, echo_time_ms=float(r.echo_time))
        if c["axis"] == "field_strength":
            target = {"field_strength_t": 1.5 if source["field_strength_t"] == 3.0 else 3.0}
        else:
            target = {"manufacturer": "GE" if source["manufacturer"] == "Siemens" else "Siemens"}
        meta.append(dict(id=c["id"], axis=c["axis"], direction=c["direction"], source=source, target=target,
                         preset_id=c["preset_id"], seed=int(c["seed"])))
    np.savez_compressed(OUT / "sources.npz", **arrays)
    (OUT / "cases.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print(f"{len(meta)} cases -> {OUT}")


if __name__ == "__main__":
    main()
