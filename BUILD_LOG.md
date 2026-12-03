# MRI-one build log

Handoff notes for whoever continues the build (a person or a new agent session). Update when work lands.

Source of truth for the product: `../product/mrone-showcase-blueprint/` (Showcase Blueprint PDF, 8 wireframes,
prototype HTML, OpenAPI draft). The product is called **MRI-one** (never "MR-one"). This repo replaces nothing:
the older clinical app `../mr-one-app` (capstone.namankundra.com) stays as it is.

## Decisions (user, 2026-12-03)

- Name MRI-one; private GitHub repo `naman777/mri-one`; Python package `mrione_client`, CLI `mrione`.
- Open web app in one shared **public** workspace with upload/queue limits; Python/CLI/HTTP use a workspace token.
- CPU worker on EC2, plus an optional Modal GPU worker for bigger batches (`modal/gpu_editor.py`).
  The saved Duke cohort uses precomputed results of the same model, labelled **replay**.
- Extras: 3D Slicer panel module, Jupyter notebook, `/showcase/detection` screen (results stay "pending";
  no cancer numbers exist, so none are shown).
- Deploy on EC2 (`ssh capstone`) at https://mri-one.namankundra.com. Ports 3000–3200 are open. Keep the
  existing services (capstone app on 3200/8100, Caddy site `capstone.caddy`, evomerge) untouched.

## Architecture

```
Browser ─► Next.js web (web/, port 3100) ─ /api/v1/* proxy (adds token) ─► FastAPI (server/, 127.0.0.1:8300)
Python client / CLI / Slicer ─► https://mri-one.namankundra.com/v1/* (Caddy) ─► FastAPI (token required)
FastAPI ─► SQLite (storage/mrione.db) + workspace files ◄─ worker (python -m mrione.worker) ─► engine (CPU) or Modal GPU
```

## Status

- [x] Backend: config, engine (editor + 4 readers), intake, SQLite, services, API per blueprint contract,
      worker with claim/heartbeat/resume/cancel/retry, replay cache, live-edit cache, export ZIP.
      `server/tests/test_flow.py` (4 pass, real edits on GPU).
- [x] Saved Duke cohort seed + replay precompute (`server/scripts/seed_sample.py`, resumable)
- [x] Web app (Next.js): landing page `/` (Three.js slice stack), studio under `app/(studio)/`: /datasets,
      /datasets/new, /datasets/{id}, /datasets/{id}/recipe, /jobs, /jobs/{id}, /jobs/{id}/review, /integrations,
      /showcase (best cases), /showcase/detection. Dark theme.
- [x] Python client + CLI (`client/`), notebook (`notebooks/`), Slicer module (`integrations/slicer/`)
- [x] Modal GPU worker (`modal/gpu_editor.py`, T4, bearer secret, CPU fallback)
- [x] Deploy (`deploy/`): systemd user units, Caddy site `mri-one.caddy`, https://mri-one.namankundra.com
- [x] Best cases: `server/scripts/build_showcase.py` edits all 934 test slices on both axes (local GPU, seed 42+row);
      `server/scripts/select_showcase.py` computes rates with bootstrap CIs and picks cases by the rule stated on
      the page. Outputs: `server/showcase_full/` (gitignored), `web/src/data/showcase-*.json`, `web/public/showcase/`.

## Tested (2026-12-03)

- UI: upload 5 files + CSV (metadata-missing flag), recipe with edit limit, live preview, queue, cancel, retry
  (edit-limit items carried across), review, export ZIP download. Mobile layout of landing, gallery, studio menu.
- Client/CLI end to end, idempotent job creation, typed errors, Modal vs CPU outputs identical (max diff 0.0).
