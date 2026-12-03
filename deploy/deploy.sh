#!/usr/bin/env bash
# Ship MRI-one to the EC2 host and (re)start it. Run from the repo root in Git Bash:
#   bash deploy/deploy.sh            # code + web build + restart
#   bash deploy/deploy.sh --bundle   # also copy server/sample_bundle and seed the saved cohort
# Layout on the host: ~/mri-one/{app,venv,storage,env}. Node comes from ~/mrone-app/bin (shared, read-only use).
# The first run needs the env file (deploy/env.example) and the Caddy site (deploy/mri-one.caddy, needs sudo).
set -euo pipefail
HOST=${MRIONE_HOST:-capstone}
cd "$(dirname "$0")/.."

echo "== packing"
tar --exclude=web/node_modules --exclude=web/.next --exclude=server/storage --exclude=server/sample_bundle --exclude=server/showcase_full --exclude=server/strength_sweep \
    --exclude=__pycache__ --exclude=.pytest_cache --exclude=.git --exclude=server/.env \
    -czf "${TMPDIR:-/tmp}/mri-one.tgz" server web client modal deploy integrations notebooks README.md BUILD_LOG.md
scp -q "${TMPDIR:-/tmp}/mri-one.tgz" "$HOST:/tmp/mri-one.tgz"

if [[ "${1:-}" == "--bundle" ]]; then
  echo "== copying sample bundle"
  tar -czf "${TMPDIR:-/tmp}/mri-one-bundle.tgz" -C server sample_bundle
  scp -q "${TMPDIR:-/tmp}/mri-one-bundle.tgz" "$HOST:/tmp/mri-one-bundle.tgz"
fi

ssh "$HOST" BUNDLE="${1:-}" 'bash -s' <<'REMOTE'
set -euo pipefail
export PATH="$HOME/mrone-app/bin:$PATH"
R=$HOME/mri-one
mkdir -p "$R/app" "$R/storage"
test -f "$R/env" || { echo "missing $R/env (see deploy/env.example)"; exit 1; }
# drop tracked source dirs first so moved or deleted files do not linger (node_modules and sample_bundle are kept)
rm -rf "$R/app/web/src" "$R/app/web/public" "$R/app/server/mrione" "$R/app/server/scripts" "$R/app/server/demo_bundle" "$R/app/server/showcase_full" "$R/app/client" "$R/app/modal"
tar -xzf /tmp/mri-one.tgz -C "$R/app" && rm /tmp/mri-one.tgz

if [ ! -x "$R/venv/bin/python" ]; then
  echo "== creating venv"
  uv venv --python 3.12 "$R/venv"
  uv pip install --python "$R/venv/bin/python" --index-url https://download.pytorch.org/whl/cpu torch torchvision
fi
uv pip install --python "$R/venv/bin/python" -q -r "$R/app/server/requirements.txt"

echo "== building web"
cd "$R/app/web"
npm ci --no-audit --no-fund --loglevel=error
NEXT_PUBLIC_MRIONE_PUBLIC_URL=https://mri-one.namankundra.com NEXT_TELEMETRY_DISABLED=1 npm run build >/tmp/mri-one-build.log 2>&1 || { tail -40 /tmp/mri-one-build.log; exit 1; }
mkdir -p public/downloads
cp -f "$R/app/notebooks/mri-one-quickstart.ipynb" public/downloads/ 2>/dev/null || true

mkdir -p "$HOME/.config/systemd/user"
cp "$R/app/deploy/systemd/"mri-one-*.service "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable mri-one-api mri-one-worker mri-one-web >/dev/null 2>&1
systemctl --user restart mri-one-api mri-one-worker mri-one-web

if [ "$BUNDLE" = "--bundle" ]; then
  echo "== seeding saved cohort"
  rm -rf "$R/app/server/sample_bundle" && tar -xzf /tmp/mri-one-bundle.tgz -C "$R/app/server" && rm /tmp/mri-one-bundle.tgz
  cd "$R/app/server"
  set -a; . "$R/env"; set +a
  MRIONE_TORCH_THREADS=2 "$R/venv/bin/python" scripts/seed_sample.py --bundle sample_bundle --workspace public
  for ws in $(echo "${MRIONE_TOKENS:-}" | tr ',' '\n' | cut -d: -f1); do
    MRIONE_TORCH_THREADS=2 "$R/venv/bin/python" scripts/seed_sample.py --bundle sample_bundle --workspace "$ws"
  done
fi

sleep 4
curl -fsS http://127.0.0.1:8300/healthz && echo
curl -sS http://127.0.0.1:8300/readyz && echo
curl -fsS -o /dev/null -w "web %{http_code}\n" http://127.0.0.1:3100/datasets
REMOTE
