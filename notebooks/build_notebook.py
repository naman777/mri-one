"""Writes notebooks/mri-one-quickstart.ipynb (run: python notebooks/build_notebook.py)."""
import json
from pathlib import Path

cells = [
    ("md", """# MRI-one quickstart

This notebook walks through the researcher workflow with the `mrione_client` package:

1. connect and read the service capabilities,
2. add scans with their scanner details,
3. check them and plan an **augment** run (keep originals, add up to 50 copies of 1.5 T training slices edited toward 3.0 T),
4. preview one edit,
5. run the batch, review reader verdicts, and download the dataset with its run record.

Outputs are synthetic research images for robustness and augmentation experiments. They are not for diagnosis.

Install the client first: `pip install mrione_client-1.0.0-py3-none-any.whl numpy matplotlib`."""),
    ("code", """import os, zipfile, io, json
from pathlib import Path
from mrione_client import Client, MRIoneError

# Set these to your service and workspace token (or export MRIONE_URL / MRIONE_TOKEN).
os.environ.setdefault("MRIONE_URL", "https://mri-one.namankundra.com")
mr = Client.from_env(client_name="notebook")
caps = mr.capabilities()
print("model:", caps.model_version)
print("presets:", caps.preset_ids)
print("limits:", caps.limits)"""),
    ("md", """## 1. Get example scans

The import example kit has de-identified Duke breast MRI axial T1 slices (PNG), one DICOM file and a `scans.csv` with two rows that are deliberately wrong, so you can see how the check reports them."""),
    ("code", """import urllib.request
kit = Path("mri-one-import-example")
if not kit.exists():
    data = urllib.request.urlopen(os.environ["MRIONE_URL"].rstrip("/") + "/samples/mri-one-import-example.zip").read()
    zipfile.ZipFile(io.BytesIO(data)).extractall(kit)
sorted(p.name for p in kit.rglob("*") if p.is_file())[:10]"""),
    ("md", "## 2. Create a dataset and add the scans"),
    ("code", """ds = mr.create_dataset("Notebook quickstart")
res = mr.add_files(ds.id, kit / "scans", csv=kit / "scans.csv")
print(len(res["added"]), "added;", len(res["failed"]), "failed")
for f in res["failed"]:
    print("  ", f)"""),
    ("md", "## 3. Check the scans"),
    ("code", """check = mr.validate(ds.id)
print(check.eligibility_counts)
for issue in check.issues:
    print(issue)"""),
    ("md", """## 4. Plan: keep originals, add up to 50 copies of 1.5 T training slices that look like 3.0 T

In **augment** mode the plan edits only training-split slices; validation and test slices are kept as originals (`held_out_split`)."""),
    ("code", """plan = mr.plan(ds.id, validation_id=check.id, recipe="augment", target={"field_strength_t": 3.0}, max_edits=50)
print(plan.counts)
edits = mr.plan_items(plan.id, action="edit")
print(len(edits), "slices will be edited")"""),
    ("md", "## 5. Preview one edit"),
    ("code", """import numpy as np
import matplotlib.pyplot as plt

preview = mr.start_job(plan.id, mode="preview", item_id=edits[0].item_id)
preview = mr.wait_for_job(preview.id)
item = mr.job_items(preview.id)[0]
orig = mr.load_array(preview.id, item.id, "original_npy")
edit = mr.load_array(preview.id, item.id, "edited_npy")
fig, ax = plt.subplots(1, 3, figsize=(10, 3.5))
ax[0].imshow(orig, cmap="gray"); ax[0].set_title("original")
ax[1].imshow(edit, cmap="gray"); ax[1].set_title("edited toward 3.0 T")
ax[2].imshow(np.abs(edit - orig), cmap="magma"); ax[2].set_title("|difference|")
for a in ax: a.axis("off")
for v in item.reader_verdicts:
    print(f"{v['reader_name']:<38} independent={v['independent']!s:<5} sees target: {v['agrees']}")"""),
    ("md", """The original predictor was trained on the same split as the editor; the three held-out ResNet-18 readers were not. Treat agreement from the original predictor alone as weak evidence."""),
    ("md", "## 6. Run the batch and download"),
    ("code", """job = mr.start_job(plan.id, mode="batch")
job = mr.wait_for_job(job.id)
print(job.status, job.counts)
out = mr.export(job.id, "mri-one-quickstart.zip", allow_partial=True)
print("saved", out)"""),
    ("code", """with zipfile.ZipFile(out) as z:
    manifest = json.loads(z.read("manifest.json"))
    print(manifest["model_version"], manifest["counts"])
    print(z.read("items.csv").decode().splitlines()[:5])"""),
    ("md", """`items.csv` lists every output (original copies as `src_*`, edited copies as `syn_*`), with the source item, action, preset, seed and reader verdicts. `manifest.json` is the run record: dataset revision, plan, model version and counts. Skipped and failed items are listed with their reasons."""),
]

nb = {
    "cells": [
        {"cell_type": "markdown", "metadata": {}, "source": src.splitlines(keepends=True)} if kind == "md" else
        {"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [], "source": src.splitlines(keepends=True)}
        for kind, src in cells
    ],
    "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                 "language_info": {"name": "python"}},
    "nbformat": 4, "nbformat_minor": 5,
}
out = Path(__file__).with_name("mri-one-quickstart.ipynb")
out.write_text(json.dumps(nb, indent=1), encoding="utf-8")
print("wrote", out)
