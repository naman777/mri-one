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
      /showcase (best cases), /showcase/detection. Light clinical theme (see below).
- [x] Python client + CLI (`client/`), notebook (`notebooks/`), Slicer module (`integrations/slicer/`)
- [x] Modal GPU worker (`modal/gpu_editor.py`, T4, bearer secret, CPU fallback)
- [x] Deploy (`deploy/`): systemd user units, Caddy site `mri-one.caddy`, https://mri-one.namankundra.com
- [x] Best cases: `server/scripts/build_showcase.py` edits all 934 test slices on both axes (local GPU, seed 42+row);
      `server/scripts/select_showcase.py` computes rates with bootstrap CIs and picks cases by the rule stated on
      the page. Outputs: `server/showcase_full/` (gitignored), `web/src/data/showcase-*.json`, `web/public/showcase/`.
- [x] Live edit on the landing page (`#live`): `POST /v1/demo/edits` (`server/mrione/demo.py`) edits one best-case
      slice on the Modal GPU (CPU fallback) and returns the denoising trajectory (`engine.edit_trace`: forward
      noising, x_t and the model's clean-slice estimate every t/25 steps; no extra random draws, so the edit equals
      `edit_batch`). Sources: `server/demo_bundle/` (`scripts/build_demo_bundle.py`). Stored per (case, seed); one
      fresh edit at a time; `MRIONE_DEMO_EDITS_PER_HOUR` (60). Best-cases detail links here ("Run this edit live").
- [x] Compare slider (`web/src/components/compare-slider.tsx`): drag/keys wipe, right side switches to the signed
      difference or 1 − local SSIM (`imaging.ssim_png`, new `_s.png` per best case). Used in the gallery, live edit
      and strength explorer.
- [x] Edit-strength explorer on the landing page (`#strength`): `server/scripts/build_strength_sweep.py` +
      `modal/sweep_editor.py` edit the paper's 100-slice set at t = 25…500 (w = 5) on both axes; rates with
      patient-clustered CIs and SSIM medians in `web/src/data/strength-sweep.json`, example frames in `web/public/sweep/`.
- [x] Light clinical theme (user request, replaces the dark/green theme): tokens in `web/src/app/globals.css`
      (white and cool-grey surfaces, navy ink, one clinical blue #1d63c4, WCAG AA text). Navy panels use the `.on-dark`
      class, which re-points the same tokens for light text. Images stay on black; the 3D hero sits in a navy viewport.
      Chart series: original CNN #2a6fdb, independent judges #0e8a5b (dataviz validator passes on white).

## Tested (2026-12-03)

- UI: upload 5 files + CSV (metadata-missing flag), recipe with edit limit, live preview, queue, cancel, retry
  (edit-limit items carried across), review, export ZIP download. Mobile layout of landing, gallery, studio menu.
- Client/CLI end to end, idempotent job creation, typed errors, Modal vs CPU outputs identical (max diff 0.0).
