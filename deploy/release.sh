#!/usr/bin/env bash
# Runs on the EC2 host. Build in a separate directory before changing the live app.
set -euo pipefail
export PATH="$HOME/mrone-app/bin:$PATH"

root=$HOME/mri-one
release=$1
mode=$2
app=$root/app
units=$HOME/.config/systemd/user
services=(mri-one-api mri-one-worker mri-one-web)
previous=
new_venv=
new_bundle=
activated=false
committed=false

[[ "$release" == "$root"/releases/release.* && -f "$release/source.tgz" ]]
exec 9>"$root/deploy.lock"
flock --timeout 120 9

point_to() {
  ln -sfn -- "$1" "$2.next"
  mv -Tf -- "$2.next" "$2"
}

restart_services() {
  mkdir -p "$units"
  cp "$app/deploy/systemd/"mri-one-*.service "$units/" || return
  systemctl --user daemon-reload || return
  systemctl --user enable "${services[@]}" || return
  systemctl --user restart "${services[@]}"
}

wait_for_services() {
  for attempt in {1..15}; do
    if systemctl --user is-active --quiet mri-one-api \
      && systemctl --user is-active --quiet mri-one-worker \
      && systemctl --user is-active --quiet mri-one-web \
      && curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:8300/readyz \
      && curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:3100/datasets; then
      return 0
    fi
    sleep 3
  done
  return 1
}

cleanup() {
  status=$?
  if [[ "$committed" == true ]]; then
    return "$status"
  fi

  if [[ "$activated" == true && -n "$previous" ]]; then
    echo 'Deployment failed. Restoring the previous release.' >&2
    if ! point_to "$previous" "$app" || ! restart_services || ! wait_for_services; then
      echo 'The previous release could not be confirmed healthy.' >&2
      return "$status"
    fi
  fi

  # Keep a first installation's app files available if there is no previous release.
  if [[ "$activated" == false || -n "$previous" ]]; then
    rm -rf -- "$release"
    if [[ -n "$new_venv" ]]; then rm -rf -- "$new_venv"; fi
    if [[ -n "$new_bundle" ]]; then rm -rf -- "$new_bundle"; fi
  fi
  return "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

test -f "$root/env" || { echo "Missing $root/env (see deploy/env.example)" >&2; exit 1; }
mkdir -p "$root/storage" "$root/venvs" "$root/bundles"
tar -xzf "$release/source.tgz" -C "$release"
rm -- "$release/source.tgz"

requirements=$release/server/requirements.txt
read -r requirements_hash _ < <(sha256sum "$requirements")
venv=$root/venvs/$requirements_hash
if [[ ! -e "$venv" ]]; then
  new_venv=$venv
  if [[ -x "$root/venv/bin/python" ]] && cmp -s "$app/server/requirements.txt" "$requirements"; then
    ln -s "$root/venv" "$venv"
  else
    uv venv --python 3.12 "$venv"
    uv pip install --python "$venv/bin/python" --index-url https://download.pytorch.org/whl/cpu torch torchvision
    uv pip install --python "$venv/bin/python" -r "$requirements"
  fi
fi
ln -s "$venv" "$release/.venv"

if [[ "$mode" == --bundle ]]; then
  new_bundle=$(mktemp -d "$root/bundles/bundle.XXXXXXXX")
  tar -xzf "$release/bundle.tgz" -C "$new_bundle"
  rm -- "$release/bundle.tgz"
  ln -s "$new_bundle/sample_bundle" "$release/server/sample_bundle"
elif [[ -d "$app/server/sample_bundle" ]]; then
  if [[ -L "$app/server/sample_bundle" ]]; then
    ln -s "$(readlink -f "$app/server/sample_bundle")" "$release/server/sample_bundle"
  else
    new_bundle=$(mktemp -d "$root/bundles/bundle.XXXXXXXX")
    cp -a "$app/server/sample_bundle" "$new_bundle/"
    ln -s "$new_bundle/sample_bundle" "$release/server/sample_bundle"
  fi
fi

echo 'Building the release'
(
  cd "$release/web"
  npm ci --no-audit --no-fund --loglevel=error
  NEXT_PUBLIC_MRIONE_PUBLIC_URL=https://mri-one.namankundra.com NEXT_TELEMETRY_DISABLED=1 npm run build
)
cp -f "$release/notebooks/mri-one-quickstart.ipynb" "$release/web/public/downloads/"

older=$(readlink "$root/previous" || true)
if [[ -L "$app" ]]; then
  previous=$(readlink -f "$app")
elif [[ -d "$app" ]]; then
  previous=$(mktemp -d "$root/releases/legacy.XXXXXXXX")
  activated=true
  mv -T -- "$app" "$previous"
fi
activated=true
point_to "$release" "$app"
restart_services
wait_for_services

if [[ "$mode" == --bundle ]]; then
  (
    cd "$app/server"
    set -a
    . "$root/env"
    set +a
    export MRIONE_TORCH_THREADS=2
    "$venv/bin/python" scripts/seed_sample.py --bundle sample_bundle --workspace public
    IFS=, read -ra tokens <<< "${MRIONE_TOKENS:-}"
    for token in "${tokens[@]}"; do
      "$venv/bin/python" scripts/seed_sample.py --bundle sample_bundle --workspace "${token%%:*}"
    done
  )
fi

if [[ -n "$previous" ]]; then point_to "$previous" "$root/previous"; fi
committed=true
if [[ "$older" == "$root"/releases/release.* && "$older" != "$previous" && "$older" != "$release" ]]; then
  rm -rf -- "$older"
fi
echo "Deployment ready: $release"
