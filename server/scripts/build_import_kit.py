"""Build web/public/samples/mri-one-import-example.zip: a small kit to try the import flow.

Contents: 12 de-identified Duke breast MRI axial T1 slices as 8-bit PNG (from the processed 128x128 test split),
one freshly written DICOM file carrying only the scanner tags MRI-one reads (no patient fields), and scans.csv.
Two CSV rows are wrong on purpose: one names an unsupported sequence, one has no field strength.

Run from server/:  python scripts/build_import_kit.py
"""
import csv
import io
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
RESEARCH = REPO.parent / "counterfactual-mri-generation"
OUT = REPO / "web" / "public" / "samples" / "mri-one-import-example.zip"


def png_bytes(a):
    buf = io.BytesIO()
    Image.fromarray((np.clip(a, 0, 1) * 255).round().astype(np.uint8)).save(buf, format="PNG")
    return buf.getvalue()


def dicom_bytes(a, manufacturer, field, echo):
    import pydicom
    from pydicom.dataset import FileDataset, FileMetaDataset
    from pydicom.uid import ExplicitVRLittleEndian, MRImageStorage, generate_uid
    meta = FileMetaDataset()
    meta.MediaStorageSOPClassUID = MRImageStorage
    meta.MediaStorageSOPInstanceUID = generate_uid()
    meta.TransferSyntaxUID = ExplicitVRLittleEndian
    ds = FileDataset("example.dcm", {}, file_meta=meta, preamble=b"\0" * 128)
    ds.SOPClassUID, ds.SOPInstanceUID = MRImageStorage, meta.MediaStorageSOPInstanceUID
    ds.StudyInstanceUID, ds.SeriesInstanceUID = generate_uid(), generate_uid()
    ds.Modality, ds.Manufacturer = "MR", manufacturer
    ds.MagneticFieldStrength, ds.EchoTime = field, echo
    ds.SeriesDescription = "ax t1"
    px = (np.clip(a, 0, 1) * 4095).round().astype(np.uint16)
    ds.Rows, ds.Columns = px.shape
    ds.SamplesPerPixel, ds.PhotometricInterpretation = 1, "MONOCHROME2"
    ds.BitsAllocated, ds.BitsStored, ds.HighBit, ds.PixelRepresentation = 16, 12, 11, 0
    ds.PixelData = px.tobytes()
    buf = io.BytesIO()
    pydicom.dcmwrite(buf, ds, enforce_file_format=True)
    return buf.getvalue()


def main():
    df = pd.read_csv(RESEARCH / "data/processed/ax_t1_128/splits/test.csv")
    rows, files = [], {}
    # Three patients: two GE 1.5 T (train), one Siemens 3.0 T (validation). Four slices each, middle of the stack.
    ge15 = df[(df.manufacturer_label == 0) & (df.field_strength_label == 0)].patient_id.unique()[:2]
    sie3 = df[(df.manufacturer_label == 1) & (df.field_strength_label == 1)].patient_id.unique()[:1]
    for n, (pid, split) in enumerate([(ge15[0], "train"), (ge15[1], "train"), (sie3[0], "validation")]):
        sub = df[df.patient_id == pid].sort_values("instance_number")
        sub = sub.iloc[len(sub) // 2 - 2: len(sub) // 2 + 2]
        for k, (_, r) in enumerate(sub.iterrows()):
            a = np.load(RESEARCH / r.image_path.replace("\\", "/"))
            name = f"patient{n + 1}_slice{k + 1}.png"
            files[f"scans/{name}"] = png_bytes(a)
            rows.append(dict(file=name, patient_key=f"example-p{n + 1}", split=split, sequence="ax t1",
                             manufacturer="GE" if r.manufacturer_label == 0 else "Siemens",
                             field_strength_t=1.5 if r.field_strength_label == 0 else 3.0, echo_time_ms=r.echo_time))
    # One DICOM (scanner fields come from its header, so its CSV row only gives patient and split).
    first = np.load(RESEARCH / df[df.patient_id == ge15[0]].iloc[0].image_path.replace("\\", "/"))
    files["scans/patient1_extra.dcm"] = dicom_bytes(first, "GE MEDICAL SYSTEMS", 1.5, rows[0]["echo_time_ms"])
    rows.append(dict(file="patient1_extra.dcm", patient_key="example-p1", split="train", sequence="", manufacturer="",
                     field_strength_t="", echo_time_ms=""))
    # Deliberate problems.
    rows[5]["sequence"] = "ax t2"          # unsupported sequence
    rows[9]["field_strength_t"] = ""       # missing scanner detail
    sio = io.StringIO()
    w = csv.DictWriter(sio, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
    files["scans.csv"] = sio.getvalue().encode()
    files["README.txt"] = (
        "MRI-one import example\n\n"
        "scans/       12 axial T1 breast MRI slices (PNG, 128x128) from the public Duke Breast Cancer MRI collection,\n"
        "             plus one DICOM written for this kit with only Manufacturer, MagneticFieldStrength, EchoTime\n"
        "             and SeriesDescription set.\n"
        "scans.csv    One row per file: file, patient_key, split, sequence, manufacturer, field_strength_t, echo_time_ms.\n\n"
        "Two rows are wrong on purpose so you can see how the check reports them:\n"
        f"  {rows[5]['file']}: sequence 'ax t2' (not supported)\n"
        f"  {rows[9]['file']}: no field strength\n").encode()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items():
            z.writestr(k, v)
    print("wrote", OUT, len(files), "files")


if __name__ == "__main__":
    main()
