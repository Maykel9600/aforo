#!/usr/bin/env bash
# Secretos en el código (y en el historial, si lo hay) y vulnerabilidades en dependencias.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
root=$(pwd -W 2>/dev/null || pwd)
gitleaks=zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f
trivy=aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36

if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  echo '.env está versionado: contiene secretos' >&2
  exit 1
fi
docker run --rm -v "$root:/repo:ro" "$gitleaks" dir /repo --config /repo/.gitleaks.toml --redact --no-banner
if git rev-parse --verify -q HEAD >/dev/null; then
  docker run --rm -v "$root:/repo:ro" "$gitleaks" git /repo --config /repo/.gitleaks.toml --redact --no-banner
fi
docker run --rm -v "$root:/repo:ro" -v aforo-trivy-cache:/root/.cache "$trivy" fs /repo \
  --scanners vuln,misconfig --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 \
  --skip-dirs '**/node_modules' --include-dev-deps --quiet
