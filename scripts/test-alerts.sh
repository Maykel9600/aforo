#!/usr/bin/env bash
# Comprueba la configuración de Prometheus y simula cada alerta.
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/.."
root=$(pwd -W 2>/dev/null || pwd)
prometheus=$(sed -n 's/^ *image: \(prom\/prometheus:.*\)$/\1/p' compose.observability.yaml)
promtool() {
  docker run --rm --network none -v "$root/infra/observability:/etc/prometheus:ro" \
    -w /etc/prometheus --entrypoint promtool "$prometheus" "$@"
}
promtool check config prometheus.yaml
promtool test rules alerts.test.yaml
