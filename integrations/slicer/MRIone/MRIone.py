"""MRI-one panel for 3D Slicer.

Sends one de-identified slice to the MRI-one service as a preview job and shows the returned
original and edited previews with the job ID. Image editing and model inference stay in the
MRI-one service; this module only calls its HTTP API (same endpoints as the web app and Python client).

Install: Edit > Application Settings > Modules > Additional module paths > add this folder's parent,
or Developer Tools > Extension Wizard > Add module from path. Restart Slicer; the module is under
"MRI-one".
"""
import io
import json
import os
import urllib.error
import urllib.request
import uuid

import numpy as np
import qt
import slicer
from slicer.ScriptedLoadableModule import ScriptedLoadableModule, ScriptedLoadableModuleLogic, ScriptedLoadableModuleWidget

DATASET_NAME = "3D Slicer requests"


class MRIone(ScriptedLoadableModule):
    def __init__(self, parent):
        ScriptedLoadableModule.__init__(self, parent)
        parent.title = "MRI-one"
        parent.categories = ["MRI-one"]
        parent.contributors = ["MRI-one capstone team (Thapar Institute, CPG-328)"]
        parent.helpText = ("Request a scanner-setting edit (field strength or manufacturer) for one axial T1 breast MRI "
                           "slice from an MRI-one service. Outputs are synthetic research images, not for diagnosis.")
        parent.acknowledgementText = "Uses the MRI-one research API."


class Api:
    def __init__(self, url, token):
        self.url, self.token = url.rstrip("/"), token

    def req(self, method, path, body=None, files=None, headers=None, raw=False):
        h = {"Authorization": f"Bearer {self.token}", "X-MRIone-Client": "3d-slicer", **(headers or {})}
        data = None
        if files is not None:
            boundary = uuid.uuid4().hex
            parts = []
            for name, (filename, content, ctype) in files.items():
                head = f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"'
                head += f'; filename="{filename}"\r\nContent-Type: {ctype}\r\n\r\n' if filename else "\r\n\r\n"
                parts.append(head.encode() + (content if isinstance(content, bytes) else content.encode()) + b"\r\n")
            data = b"".join(parts) + f"--{boundary}--\r\n".encode()
            h["Content-Type"] = f"multipart/form-data; boundary={boundary}"
        elif body is not None:
            data = json.dumps(body).encode()
            h["Content-Type"] = "application/json"
        r = urllib.request.Request(self.url + path, data=data, method=method, headers=h)
        try:
            with urllib.request.urlopen(r, timeout=120) as resp:
                content = resp.read()
        except urllib.error.HTTPError as e:
            try:
                err = json.loads(e.read())
                raise RuntimeError(f"{err.get('code')}: {err.get('message')}")
            except ValueError:
                raise RuntimeError(f"HTTP {e.code}")
        return content if raw else (json.loads(content) if content else None)


class MRIoneLogic(ScriptedLoadableModuleLogic):
    def slice_array(self, volume_node, k):
        arr = slicer.util.arrayFromVolume(volume_node)  # [k, j, i]
        k = max(0, min(int(k), arr.shape[0] - 1))
        return np.ascontiguousarray(arr[k].astype(np.float32))

    def submit(self, api, image, meta, target):
        """Upload the slice, validate, plan, and queue a preview job. Returns (job, dataset_id)."""
        ds = next((d for d in api.req("GET", "/v1/datasets?limit=500")["items"] if d["name"] == DATASET_NAME), None)
        if ds is None:
            ds = api.req("POST", "/v1/datasets", {"name": DATASET_NAME})
        buf = io.BytesIO()
        np.save(buf, image, allow_pickle=False)
        item = api.req("POST", f"/v1/datasets/{ds['id']}/items",
                       files={"file": (f"slicer_{uuid.uuid4().hex[:8]}.npy", buf.getvalue(), "application/octet-stream"),
                              "metadata_json": (None, json.dumps(meta), "application/json")})
        val = api.req("POST", f"/v1/datasets/{ds['id']}/validations")
        elig = next((it for it in api.req("GET", f"/v1/datasets/{ds['id']}/items?limit=500")["items"] if it["id"] == item["id"]), None)
        if not elig or elig["eligibility"] != "eligible":
            raise RuntimeError(f"The slice is not eligible: {elig and elig['eligibility']} {elig and elig['reason_codes']}")
        plan = api.req("POST", f"/v1/datasets/{ds['id']}/plans", {"validation_id": val["id"], "recipe": "harmonise", "target": target})
        job = api.req("POST", "/v1/jobs", {"plan_id": plan["id"], "mode": "preview", "item_id": item["id"]},
                      headers={"Idempotency-Key": uuid.uuid4().hex})
        return job, ds["id"]


class MRIoneWidget(ScriptedLoadableModuleWidget):
    def setup(self):
        ScriptedLoadableModuleWidget.setup(self)
        self.logic = MRIoneLogic()
        self.job = None
        form = qt.QFormLayout()
        box = qt.QGroupBox("Service")
        box.setLayout(form)
        self.layout.addWidget(box)
        settings = qt.QSettings()
        self.url = qt.QLineEdit(settings.value("MRIone/url", os.environ.get("MRIONE_URL", "https://mri-one.namankundra.com")))
        self.token = qt.QLineEdit(settings.value("MRIone/token", os.environ.get("MRIONE_TOKEN", "")))
        self.token.setEchoMode(qt.QLineEdit.Password)
        form.addRow("Service URL", self.url)
        form.addRow("Workspace token", self.token)

        f2 = qt.QFormLayout()
        box2 = qt.QGroupBox("Source slice")
        box2.setLayout(f2)
        self.layout.addWidget(box2)
        self.volume = slicer.qMRMLNodeComboBox()
        self.volume.nodeTypes = ["vtkMRMLScalarVolumeNode"]
        self.volume.setMRMLScene(slicer.mrmlScene)
        self.volume.noneEnabled = False
        f2.addRow("Volume", self.volume)
        self.k = qt.QSpinBox()
        self.k.setMaximum(10000)
        f2.addRow("Slice index (k)", self.k)
        self.mfg = qt.QComboBox(); self.mfg.addItems(["GE", "Siemens"])
        self.fs = qt.QComboBox(); self.fs.addItems(["1.5", "3.0"])
        self.echo = qt.QDoubleSpinBox(); self.echo.setDecimals(3); self.echo.setRange(0.1, 100); self.echo.setValue(9.0)
        self.patient = qt.QLineEdit(); self.patient.setPlaceholderText("Research code, not a name")
        f2.addRow("Manufacturer", self.mfg)
        f2.addRow("Field strength (T)", self.fs)
        f2.addRow("EchoTime (ms)", self.echo)
        f2.addRow("Patient code", self.patient)
        self.readHeader = qt.QPushButton("Read scanner details from DICOM")
        f2.addRow(self.readHeader)

        f3 = qt.QFormLayout()
        box3 = qt.QGroupBox("Requested target")
        box3.setLayout(f3)
        self.layout.addWidget(box3)
        self.target = qt.QComboBox()
        self.target.addItems(["Field strength 3.0 T", "Field strength 1.5 T", "Manufacturer Siemens", "Manufacturer GE"])
        f3.addRow("Target", self.target)
        self.send = qt.QPushButton("Send preview job")
        f3.addRow(self.send)
        self.status = qt.QLabel("Not sent.")
        self.status.wordWrap = True
        self.status.setTextInteractionFlags(qt.Qt.TextSelectableByMouse)
        f3.addRow(self.status)

        imgs = qt.QHBoxLayout()
        self.left, self.right = qt.QLabel(), qt.QLabel()
        for lab in (self.left, self.right):
            lab.setMinimumSize(200, 200)
            lab.setAlignment(qt.Qt.AlignCenter)
            imgs.addWidget(lab)
        self.layout.addLayout(imgs)
        self.layout.addStretch(1)

        self.timer = qt.QTimer()
        self.timer.setInterval(3000)
        self.timer.connect("timeout()", self.poll)
        self.send.connect("clicked()", self.onSend)
        self.readHeader.connect("clicked()", self.onReadHeader)

    def api(self):
        settings = qt.QSettings()
        settings.setValue("MRIone/url", self.url.text)
        settings.setValue("MRIone/token", self.token.text)
        return Api(self.url.text, self.token.text)

    def onReadHeader(self):
        node = self.volume.currentNode()
        if not node:
            return
        uids = node.GetAttribute("DICOM.instanceUIDs")
        if not uids:
            self.status.text = "This volume was not loaded from DICOM; enter the scanner details by hand."
            return
        path = slicer.dicomDatabase.fileForInstance(uids.split()[0])
        man = slicer.dicomDatabase.fileValue(path, "0008,0070").lower()
        fs = slicer.dicomDatabase.fileValue(path, "0018,0087")
        te = slicer.dicomDatabase.fileValue(path, "0018,0081")
        self.mfg.setCurrentText("Siemens" if "siemens" in man else "GE")
        if fs:
            self.fs.setCurrentText("3.0" if float(fs) > 2 else "1.5")
        if te:
            self.echo.setValue(float(te))
        self.status.text = "Scanner details read from the DICOM header."

    def onSend(self):
        node = self.volume.currentNode()
        if not node:
            self.status.text = "Choose a volume."
            return
        t = self.target.currentText
        target = {"field_strength_t": float(t.split()[-2])} if t.startswith("Field") else {"manufacturer": t.split()[-1]}
        meta = {"sequence": "ax t1", "manufacturer": self.mfg.currentText, "field_strength_t": float(self.fs.currentText),
                "echo_time_ms": self.echo.value, "split": "unspecified"}
        if self.patient.text.strip():
            meta["patient_key"] = self.patient.text.strip()
        try:
            slicer.app.setOverrideCursor(qt.Qt.WaitCursor)
            self.job, _ = self.logic.submit(self.api(), self.logic.slice_array(node, self.k.value), meta, target)
            self.status.text = f"Job {self.job['id']} queued. Open it in the MRI-one web app: {self.url.text.rstrip('/')}/jobs/{self.job['id']}"
            self.timer.start()
        except Exception as e:
            self.status.text = f"Could not send: {e}"
        finally:
            slicer.app.restoreOverrideCursor()

    def poll(self):
        if not self.job:
            return
        api = self.api()
        try:
            job = api.req("GET", f"/v1/jobs/{self.job['id']}")
        except Exception as e:
            self.status.text = f"Status check failed: {e}"
            return
        self.status.text = f"Job {job['id']}: {job['status']}{' (saved replay)' if job.get('replay') else ''}\n{self.url.text.rstrip('/')}/jobs/{job['id']}/review"
        if job["status"] not in ("succeeded", "partial", "failed", "cancelled"):
            return
        self.timer.stop()
        item = api.req("GET", f"/v1/jobs/{job['id']}/items")["items"][0]
        if item["status"] != "edited":
            self.status.text += f"\nNo edit: {item.get('reason')}"
            return
        for kind, label in (("original_png", self.left), ("edited_png", self.right)):
            data = api.req("GET", f"/v1/jobs/{job['id']}/items/{item['id']}/artifacts/{kind}", raw=True)
            pix = qt.QPixmap()
            pix.loadFromData(qt.QByteArray(data))
            label.setPixmap(pix.scaled(240, 240, qt.Qt.KeepAspectRatio))
        agree = sum(v["agrees"] for v in item["reader_verdicts"] if v["independent"])
        self.status.text += (f"\nIndependent readers seeing the target: {agree}/{sum(v['independent'] for v in item['reader_verdicts'])}. "
                             "Previews are 128x128 research outputs; the native volume is unchanged.")
