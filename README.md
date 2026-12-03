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

See `deploy/deploy.sh`. The site is `https://mri-one.namankundra.com`: Caddy sends `/v1/*`, `/openapi.json`,
`/docs`, `/healthz` and `/readyz` to the API on 127.0.0.1:8300 and everything else to Next.js on 127.0.0.1:3100.

## Detection showcase data

The images in `web/public/detection/` include preprocessed and synthetically edited slices from
[Duke-Breast-Cancer-MRI](https://doi.org/10.7937/TCIA.e3sv-re93) (Saha et al., 2021, The Cancer Imaging Archive).
The source images and annotation boxes are licensed under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
The showcase page includes the full dataset citation.
