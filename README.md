# MRI-one · Dataset Drop Lab

MRI-one prepares breast MRI research datasets for training and scanner comparisons. A researcher adds
de-identified axial T1 slices with their scanner details, MRI-one checks them, and a plan either
**augments** the training split (keep every original, add edited copies toward another field strength)
or **harmonises** a set toward 1.5 T or 3.0 T. Every edited copy comes with original predictor scores
and a run record, and the result downloads as a ZIP.

Outputs are synthetic research images, not acquired scans, and not for diagnosis.

The editor is the conditional diffusion model from the Thapar Institute capstone (CPG-328) in
`../counterfactual-mri-generation`: SDEdit-style partial noising and denoising with classifier-free guidance,
epoch-10 weights on 128×128 slices at t=100, w=3. Vendor and echo time are fixed source conditions.
The separate tumour detection demo uses the frozen epoch-110 EMA editor at t=100, w=5 from its own study.

## Parts

| Folder | What it is |
| --- | --- |
| `server/` | FastAPI service (`mrione.api`), job worker (`mrione.worker`), SQLite + file storage, exports, tests |
| `web/` | Next.js app: datasets, recipe and preview, jobs, review, integrations, detection showcase |
| `client/` | `mrione_client` Python package and `mrione` CLI |
| `notebooks/` | Quickstart notebook (`build_notebook.py` writes it) |
| `integrations/slicer/` | 3D Slicer scripted module that sends one slice as a preview job |
| `modal/` | Optional GPU editor on Modal, called by the worker for larger batches |
| `deploy/` | systemd user units, Caddy site and `deploy.sh` for the EC2 host |

## Run locally

```bash
cd server
pip install -r requirements.txt
python -m uvicorn mrione.api:app --port 8300      # API
python -m mrione.worker                            # worker (second terminal)
python scripts/build_sample_bundle.py              # once, needs the research data + a GPU
python scripts/seed_sample.py --bundle sample_bundle --workspace public
cd ../web && npm install && npm run dev            # http://localhost:3100
```

Default dev tokens: the web app uses `dev-web-token` (workspace `public`); API clients can use
`dev-team-token` (workspace `team`). Set `MRIONE_WEB_TOKEN` and `MRIONE_TOKENS="name:token,..."` in production.

Tests: `cd server && python -m pytest -q tests`.

## Live tumour detection

Open `/showcase/detection/live` from the saved detection showcase or the sidebar. Pick a
showcase slice or upload a de-identified axial T1 slice acquired at 1.5 T (PNG, DICOM or NPY).
The form needs the manufacturer and source echo time when the file lacks DICOM metadata.
The API streams the original score, partial noising and sampled denoising frames, then the score
on the synthetic edit. Both scores use the showcase's frozen detector and validation threshold.
Uploads and outputs are processed for the current request and are not added to the workspace.

The live detection endpoint uses the API server's CPU or CUDA device (`MRIONE_EDIT_DEVICE`).
The editor and echo-time statistics come from `MRIONE_RESEARCH_ROOT`, as for other edits.
The tumour detector additionally requires the study's `detector_seed0.pt` and `detector_seed0.json`.
They default to `reports/v32_detection_demo/detector` under the research root. On a host with a
separate model directory, provision both files there and set `MRIONE_DETECTOR_DIR` in the API
environment. The bundled examples contain only the exact original input arrays and scanner
settings. `server/scripts/build_detection_bundle.py` regenerates them from the published case list.

## Access

The web app is open and uses the shared `public` workspace (non-sample datasets are removed after 14 days).
API clients send `Authorization: Bearer <token>`; each token maps to its own workspace. A web visitor can
also connect a token in the sidebar, which stores it in an httpOnly cookie.

## Deploy

GitHub Actions runs the API tests with synthetic slices, lints the web app and builds Next.js on pull
requests and pushes to `main`. A push to `main` deploys to the existing EC2 host after the checks pass.
The release builds before switching the running services and restores the previous release if the new
services fail their health checks. Watch the run in the repository's Actions tab.

The `production` environment provides the `MRIONE_DEPLOY_HOST`, `MRIONE_DEPLOY_USER` and
`MRIONE_DEPLOY_KNOWN_HOSTS` variables and the `MRIONE_DEPLOY_SSH_KEY` secret. To deploy manually with the
existing `capstone` SSH alias, run `bash deploy/deploy.sh` from the repo root. Use `--bundle` to also
upload and seed the saved sample cohort.

The site is `https://mri-one.namankundra.com`. Caddy sends `/v1/*`, `/openapi.json`, `/docs`, `/healthz`
and `/readyz` to the API on 127.0.0.1:8300. Next.js serves the remaining routes on 127.0.0.1:3100.

## Detection showcase data

The images in `web/public/detection/` include preprocessed and synthetically edited slices from
[Duke-Breast-Cancer-MRI](https://doi.org/10.7937/TCIA.e3sv-re93) (Saha et al., 2021, The Cancer Imaging Archive).
The source images and annotation boxes are licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
The showcase page includes the full dataset citation.
