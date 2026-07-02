#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/deploy/docker/docker-compose.yaml}"
WEB_BASE_URL="${WEB_BASE_URL:-http://127.0.0.1:${WEB_PORT:-3000}}"
PG_URL="${PG_URL:-postgres://wren:wren@127.0.0.1:${POSTGRES_PORT:-5432}/wren}"
INTERNAL_MCP_TOKEN="${INTERNAL_MCP_TOKEN:-local-dev-mcp-token}"
GOOSE_MANAGER_BASE_URL="${GOOSE_MANAGER_BASE_URL:-http://localhost:${GOOSE_MANAGER_PORT:-3200}}"
METADATA_SERVICE_BASE_URL="${METADATA_SERVICE_BASE_URL:-http://localhost:${METADATA_SERVICE_PORT:-8090}}"
METADATA_SERVICE_TOKEN="${METADATA_SERVICE_TOKEN:-local-dev-metadata-token}"

SKIP_COMPOSE_PS="${SKIP_COMPOSE_PS:-0}"
SKIP_HEALTH="${SKIP_HEALTH:-0}"
SKIP_RUNTIME_LIFECYCLE="${SKIP_RUNTIME_LIFECYCLE:-0}"
SKIP_GOOSE_CONTRACT_SMOKE="${SKIP_GOOSE_CONTRACT_SMOKE:-0}"
SKIP_ASK_SMOKE="${SKIP_ASK_SMOKE:-0}"
SKIP_ASK_PLUS_ENTERPRISE_SMOKE="${SKIP_ASK_PLUS_ENTERPRISE_SMOKE:-0}"
SKIP_PERMISSION_SMOKE="${SKIP_PERMISSION_SMOKE:-0}"

log() {
  printf '[readiness] %s\n' "$*"
}

check_command() {
  command -v "$1" >/dev/null 2>&1 || {
    printf '[readiness] missing command: %s\n' "$1" >&2
    exit 1
  }
}

check_url() {
  local name="$1"
  local url="$2"
  log "checking ${name}: ${url}"
  curl -fsS --max-time 8 "$url" >/tmp/askone-readiness-response.txt
  log "ok ${name}"
}

run_compose_ps() {
  if [[ "${SKIP_COMPOSE_PS}" == "1" ]]; then
    log "skip docker compose ps"
    return
  fi
  check_command docker
  log "docker compose status: ${COMPOSE_FILE}"
  docker compose -f "${COMPOSE_FILE}" ps
}

run_health_checks() {
  if [[ "${SKIP_HEALTH}" == "1" ]]; then
    log "skip service health checks"
    return
  fi
  check_command curl
  check_url "core-api" "http://127.0.0.1:${CORE_API_PORT:-8000}/health"
  check_url "metadata-service" "http://127.0.0.1:${METADATA_SERVICE_PORT:-8090}/health"
  check_url "goose-runtime" "http://127.0.0.1:${GOOSE_PORT:-3100}/health"
  check_url "goose-manager" "http://127.0.0.1:${GOOSE_MANAGER_PORT:-3200}/health"
  check_url "askone-mcp-server" "http://127.0.0.1:${ASKONE_MCP_SERVER_PORT:-3300}/health"
}

json_get() {
  node -e "const fs=require('fs'); const input=JSON.parse(fs.readFileSync(0,'utf8')); const path=process.argv[1].split('.'); let value=input; for (const part of path) value=value?.[part]; process.stdout.write(value == null ? '' : String(value));" "$1"
}

json_runtime_healthy() {
  node -e "const fs=require('fs'); const input=JSON.parse(fs.readFileSync(0,'utf8')); const runtimeKey=process.argv[1]; const item=(input.items||[]).find((entry)=>entry.runtimeKey===runtimeKey); const healthy=Boolean(item && item.state==='running' && String(item.status||'').includes('healthy')); process.exit(healthy ? 0 : 1);" "$1"
}

json_runtime_absent() {
  node -e "const fs=require('fs'); const input=JSON.parse(fs.readFileSync(0,'utf8')); const runtimeKey=process.argv[1]; const item=(input.items||[]).find((entry)=>entry.runtimeKey===runtimeKey); process.exit(item ? 1 : 0);" "$1"
}

run_runtime_lifecycle_check() {
  if [[ "${SKIP_RUNTIME_LIFECYCLE}" == "1" ]]; then
    log "skip Runtime lifecycle check"
    return
  fi
  check_command curl
  check_command node
  local project_id="${ASK_SMOKE_PROJECT_ID:-23}"
  local timestamp
  timestamp="$(date +%s)"
  local session_id="readiness-runtime-${timestamp}"
  local runtime_key="readiness-user-local-admin-project-${project_id}-${timestamp}"
  local payload
  payload="{\"sessionId\":\"${session_id}\",\"userId\":\"readiness-check\",\"userEmail\":\"readiness@local.wren\",\"projectId\":${project_id},\"runtimeKey\":\"${runtime_key}\",\"llmProfile\":\"default_generation\",\"llm\":{\"provider\":\"MiniMax\",\"model\":\"${GENERATION_MODEL:-MiniMax-M2.7-highspeed}\",\"apiBase\":\"${ANTHROPIC_BASE_URL:--}\",\"secretRef\":\"env://MINIMAX_API_KEY\",\"temperature\":0,\"maxTokens\":1024}}"
  local response_file="/tmp/askone-runtime-start-${timestamp}.json"
  local sessions_file="/tmp/askone-runtime-sessions-${timestamp}.json"

  log "creating temporary Runtime via Goose Manager: ${runtime_key}"
  curl -fsS --max-time 45 -X POST "${GOOSE_MANAGER_BASE_URL}/sessions/start" -H 'content-type: application/json' --data "${payload}" -o "${response_file}"
  local created_runtime_key
  created_runtime_key="$(json_get runtimeKey <"${response_file}")"
  if [[ "${created_runtime_key}" != "${runtime_key}" ]]; then
    printf '[readiness] Runtime key mismatch: %s\n' "$(cat "${response_file}")" >&2
    exit 1
  fi

  local healthy="0"
  for _ in $(seq 1 20); do
    curl -fsS --max-time 8 "${GOOSE_MANAGER_BASE_URL}/sessions" -o "${sessions_file}"
    if json_runtime_healthy "${runtime_key}" <"${sessions_file}"; then
      healthy="1"
      break
    fi
    sleep 1
  done
  if [[ "${healthy}" != "1" ]]; then
    printf '[readiness] Runtime did not become healthy: %s\n' "$(cat "${sessions_file}" 2>/dev/null || true)" >&2
    curl -fsS --max-time 12 -X POST "${GOOSE_MANAGER_BASE_URL}/runtimes/stop" -H 'content-type: application/json' --data "{\"runtimeKey\":\"${runtime_key}\"}" >/dev/null || true
    exit 1
  fi

  log "stopping temporary Runtime: ${runtime_key}"
  curl -fsS --max-time 20 -X POST "${GOOSE_MANAGER_BASE_URL}/runtimes/stop" -H 'content-type: application/json' --data "{\"runtimeKey\":\"${runtime_key}\"}" >/dev/null
  local absent="0"
  for _ in $(seq 1 10); do
    curl -fsS --max-time 8 "${GOOSE_MANAGER_BASE_URL}/sessions" -o "${sessions_file}"
    if json_runtime_absent "${runtime_key}" <"${sessions_file}"; then
      absent="1"
      break
    fi
    sleep 1
  done
  if [[ "${absent}" != "1" ]]; then
    printf '[readiness] Runtime was not removed: %s\n' "$(cat "${sessions_file}" 2>/dev/null || true)" >&2
    exit 1
  fi
  log "ok Runtime lifecycle"
}

run_ask_smoke() {
  if [[ "${SKIP_ASK_SMOKE}" == "1" ]]; then
    log "skip Ask mainline smoke"
    return
  fi
  check_command yarn
  log "running Ask mainline smoke against ${WEB_BASE_URL}"
  (
    cd "${ROOT_DIR}/apps/web"
    ASK_SMOKE_BASE_URL="${WEB_BASE_URL}" \
      ASK_SMOKE_PG_URL="${PG_URL}" \
      ASK_SMOKE_INTERNAL_MCP_TOKEN="${INTERNAL_MCP_TOKEN}" \
      yarn smoke:ask
  )
}

run_goose_contract_smoke() {
  if [[ "${SKIP_GOOSE_CONTRACT_SMOKE}" == "1" ]]; then
    log "skip Goose ACP contract smoke"
    return
  fi
  check_command yarn
  local goose_smoke_url="${GOOSE_ACP_SMOKE_URL:-http://127.0.0.1:${GOOSE_PORT:-3100}}"
  log "running Goose ACP contract smoke against ${goose_smoke_url}"
  (
    cd "${ROOT_DIR}/apps/web"
    GOOSE_ACP_SMOKE_URL="${goose_smoke_url}" \
      GOOSE_ACP_SMOKE_MCP_URL="${WEB_BASE_URL}/api/mcp/askone?projectId=${ASK_SMOKE_PROJECT_ID:-23}&tools=metadata,query" \
      GOOSE_ACP_SMOKE_MCP_TOKEN="${INTERNAL_MCP_TOKEN}" \
      GOOSE_ACP_SMOKE_MCP_USER_ID="local-admin" \
      GOOSE_ACP_SMOKE_MCP_USER_EMAIL="${ASK_SMOKE_ADMIN_USERNAME:-${ASK_SMOKE_ADMIN_EMAIL:-admin}}" \
      GOOSE_ACP_SMOKE_MCP_USER_ROLES="admin" \
      yarn smoke:goose-contract
  )
}

run_ask_plus_enterprise_smoke() {
  if [[ "${SKIP_ASK_PLUS_ENTERPRISE_SMOKE}" == "1" ]]; then
    log "skip Ask+ enterprise smoke"
    return
  fi
  check_command yarn
  log "running Ask+ enterprise smoke against ${WEB_BASE_URL}"
  (
    cd "${ROOT_DIR}/apps/web"
    ASK_SMOKE_BASE_URL="${WEB_BASE_URL}" \
      ASK_PLUS_SMOKE_MCP_URL="${ASKONE_MCP_SERVER_BASE_URL:-http://127.0.0.1:${ASKONE_MCP_SERVER_PORT:-3300}/mcp}" \
      ASK_SMOKE_PG_URL="${PG_URL}" \
      ASK_SMOKE_INTERNAL_MCP_TOKEN="${INTERNAL_MCP_TOKEN}" \
      yarn smoke:ask-plus-enterprise
  )
}

run_permission_smoke() {
  if [[ "${SKIP_PERMISSION_SMOKE}" == "1" ]]; then
    log "skip non-admin permission smoke"
    return
  fi
  check_command yarn
  log "running non-admin permission smoke against ${WEB_BASE_URL}"
  (
    cd "${ROOT_DIR}/apps/web"
    ASK_PERMISSION_SMOKE_BASE_URL="${WEB_BASE_URL}" \
      ASK_PERMISSION_SMOKE_METADATA_ENDPOINT="${METADATA_SERVICE_BASE_URL}" \
      ASK_PERMISSION_SMOKE_METADATA_TOKEN="${METADATA_SERVICE_TOKEN}" \
      ASK_PERMISSION_SMOKE_INTERNAL_MCP_TOKEN="${INTERNAL_MCP_TOKEN}" \
      yarn smoke:permissions
  )
}

main() {
  log "start production readiness check"
  run_compose_ps
  run_health_checks
  run_runtime_lifecycle_check
  run_goose_contract_smoke
  run_ask_smoke
  run_ask_plus_enterprise_smoke
  run_permission_smoke
  log "production readiness check passed"
}

main "$@"
