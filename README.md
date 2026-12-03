# MRI-one · Dataset Drop Lab

MRI-one prepares breast MRI research datasets for training and scanner comparisons. A researcher adds
de-identified axial T1 slices with their scanner details, MRI-one checks them, and a plan either
**augments** the training split (keep every original, add edited copies toward another field strength or
manufacturer) or **harmonises** a set toward one scanner setting. Every edited copy comes with reader verdicts
and a run record, and the result downloads as a ZIP.

Outputs are synthetic research images, not acquired scans, and not for diagnosis.

The editor is the conditional diffusion model from the Thapar Institute capstone (CPG-328) in
`../counterfactual-mri-generation`: SDEdit-style partial noising and denoising with classifier-free guidance,
epoch-110 EMA weights, 128×128 slices. EchoTime is a fixed conditioning input and stays at each source value.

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
