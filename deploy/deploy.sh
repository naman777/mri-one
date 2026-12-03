#!/usr/bin/env bash
# Run from Git Bash or Linux. --bundle also uploads and seeds server/sample_bundle.
# CI supplies MRIONE_RELEASE_REF to deploy only files committed at that revision.
set -euo pipefail

host=${MRIONE_HOST:-capstone}
mode=${1:-code}
if [[ $# -gt 1 || ( "$mode" != code && "$mode" != --bundle ) ]]; then
  echo 'Usage: bash deploy/deploy.sh [--bundle]' >&2
  exit 2
fi

cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT

if [[ -n "${MRIONE_RELEASE_REF:-}" ]]; then
  git archive --format=tar.gz --output="$temp/source.tgz" "$MRIONE_RELEASE_REF" \
    server web client modal deploy integrations notebooks README.md BUILD_LOG.md
else
  tar --exclude=web/node_modules --exclude=web/.next --exclude=server/storage \
    --exclude=server/sample_bundle --exclude=server/showcase_full --exclude=server/strength_sweep \
    --exclude=__pycache__ --exclude=.pytest_cache --exclude=.git --exclude='.env*' \
    -czf "$temp/source.tgz" server web client modal deploy integrations notebooks README.md BUILD_LOG.md
fi

uploads=("$temp/source.tgz")
if [[ "$mode" == --bundle ]]; then
  tar -czf "$temp/bundle.tgz" -C server sample_bundle
  uploads+=("$temp/bundle.tgz")
fi

release=$(ssh "$host" 'mkdir -p "$HOME/mri-one/releases" && mktemp -d "$HOME/mri-one/releases/release.XXXXXXXX"')
if ! scp -q "${uploads[@]}" "$host:$release/"; then
  ssh "$host" "rm -f -- '$release/source.tgz' '$release/bundle.tgz'; rmdir -- '$release'" || true
  exit 1
fi
ssh "$host" bash -s -- "$release" "$mode" < deploy/release.sh
