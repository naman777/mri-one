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
      worker with claim/heartbeat/resume/cancel/retry, replay cache, export ZIP. `server/tests/test_flow.py` (3 pass,
      real edits on GPU).
- [ ] Saved Duke cohort seed + replay precompute (`server/scripts/seed_sample.py`)
- [ ] Web app (Next.js): /datasets, /datasets/new, /datasets/{id}, /datasets/{id}/recipe, /jobs, /jobs/{id},
      /jobs/{id}/review, /integrations, /showcase/detection
- [ ] Python client + CLI (`client/`), notebook (`notebooks/`), Slicer module (`integrations/slicer/`)
- [ ] Modal GPU worker (`modal/`)
- [ ] Deploy (`deploy/`): systemd user units, Caddy site `mri-one.caddy`, DNS A record by the user
