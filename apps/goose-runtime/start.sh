#!/usr/bin/env bash
set -euo pipefail

goose_port="${GOOSE_PORT:-${PORT:-3100}}"
execution_mcp_port="${ASKONE_EXECUTION_MCP_PORT:-3310}"
artifact_dir="${ASKDATA_ARTIFACTS_DIR:-/workspace/.askone-artifacts}"
goose_builtins="${GOOSE_BUILTINS-skills}"
execution_mcp_enabled="${ASKONE_EXECUTION_MCP_ENABLED:-true}"

case "$(printf '%s' "${goose_builtins}" | tr '[:upper:]' '[:lower:]')" in
  none|off|false|disabled)
    goose_builtins=""
    ;;
esac

mkdir -p "${artifact_dir}" /workspace/sessions

if [ "${execution_mcp_enabled}" = "true" ]; then
  (
    cd /opt/askone-mcp-server
    env \
      PORT="${execution_mcp_port}" \
      ASKDATA_ARTIFACTS_DIR="${artifact_dir}" \
      ASKDATA_REGISTERED_ARTIFACT_DIR="${ASKDATA_REGISTERED_ARTIFACT_DIR:-/data/askone-registered-artifacts}" \
      ASKDATA_PYTHON_BIN="${ASKDATA_PYTHON_BIN:-/opt/askone-python/bin/python}" \
      ASKDATA_EXECUTION_SOURCE="${ASKDATA_EXECUTION_SOURCE:-goose-project-container}" \
      node src/server.js
  ) &
  mcp_pid=$!
else
  mcp_pid=""
fi

cleanup() {
  if [ -n "${mcp_pid}" ]; then
    kill "${mcp_pid}" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT INT TERM

if [ "${execution_mcp_enabled}" = "true" ]; then
  mcp_ready="false"
  for _ in $(seq 1 60); do
    if curl -fs "http://127.0.0.1:${execution_mcp_port}/health" >/dev/null 2>&1; then
      mcp_ready="true"
      break
    fi
    sleep 0.5
  done
  if [ "${mcp_ready}" != "true" ]; then
    echo "AskOne execution MCP did not become healthy on port ${execution_mcp_port}" >&2
    exit 1
  fi
fi

goose_args=(serve --host 0.0.0.0 --port "${goose_port}")
if [ -n "${goose_builtins}" ]; then
  goose_args+=(--with-builtin "${goose_builtins}")
fi

exec goose "${goose_args[@]}"
