#!/usr/bin/env bash
set -euo pipefail
export MSYS_NO_PATHCONV=1
trivy=aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
status=0
for image in aforo-api aforo-worker aforo-migrate aforo-web; do
  echo "== $image"
  docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v aforo-trivy-cache:/root/.cache \
    "$trivy" image "$image" --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --quiet || status=1
done
exit $status
