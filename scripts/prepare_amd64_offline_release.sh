#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/deploy/docker/docker-compose.yaml}"
PLATFORM="${DOCKER_PLATFORM:-linux/amd64}"
ARCH="${OFFLINE_EXPECTED_ARCH:-amd64}"
DRY_RUN="${DRY_RUN:-0}"
SKIP_PULL="${SKIP_PULL:-0}"
SKIP_BUILD="${SKIP_BUILD:-0}"
INCLUDE_DOCLING_IMAGE="${INCLUDE_DOCLING_IMAGE:-0}"

git_sha="$(git -C "${ROOT_DIR}" rev-parse --short HEAD 2>/dev/null || printf 'nogit')"
date_tag="$(date +%Y.%m.%d)"
VERSION="${VERSION:-${date_tag}-${git_sha}-${ARCH}}"

export DOCKER_DEFAULT_PLATFORM="${PLATFORM}"
export POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:15}"
export QDRANT_IMAGE="${QDRANT_IMAGE:-qdrant/qdrant:v1.15.0}"
export CORE_API_IMAGE="${CORE_API_IMAGE:-wren-askdata-core-api:${VERSION}}"
export METADATA_SERVICE_IMAGE="${METADATA_SERVICE_IMAGE:-wren-askdata-metadata-service:${VERSION}}"
export GOOSE_RUNTIME_IMAGE="${GOOSE_RUNTIME_IMAGE:-wren-askdata-goose:${VERSION}}"
export ASKONE_MCP_SERVER_IMAGE="${ASKONE_MCP_SERVER_IMAGE:-wren-askdata-askone-mcp-server:${VERSION}}"
export GOOSE_MANAGER_IMAGE="${GOOSE_MANAGER_IMAGE:-wren-askdata-goose-manager:${VERSION}}"
export WEB_IMAGE="${WEB_IMAGE:-wren-askdata-web:${VERSION}}"
export DOCLING_PARSER_IMAGE="${DOCLING_PARSER_IMAGE:-wren-askdata-docling-parser:${VERSION}}"
export OFFLINE_ARCHIVE_NAME="${OFFLINE_ARCHIVE_NAME:-askone-offline-images-${VERSION}.tar.gz}"
export OFFLINE_EXPECTED_ARCH="${ARCH}"
export INCLUDE_DOCLING_IMAGE

RELEASE_ROOT="${OFFLINE_RELEASE_ROOT:-${ROOT_DIR}/dist/offline/releases}"
RELEASE_DIR="${OFFLINE_RELEASE_DIR:-${RELEASE_ROOT}/askone-offline-release-${VERSION}}"
IMAGE_DIR="${RELEASE_DIR}/images"
COMPOSE_DIR="${RELEASE_DIR}/compose"
SCRIPTS_DIR="${RELEASE_DIR}/scripts"
DOCS_DIR="${RELEASE_DIR}/docs"

log() {
  printf '[offline-release] %s\n' "$*"
}

run() {
  printf '+'
  printf ' %q' "$@"
  printf '\n'
  if [[ "${DRY_RUN}" != "1" ]]; then
    "$@"
  fi
}

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    printf '[offline-release] missing command: %s\n' "$1" >&2
    exit 1
  fi
}

write_release_files() {
  run mkdir -p "${IMAGE_DIR}" "${COMPOSE_DIR}" "${SCRIPTS_DIR}" "${DOCS_DIR}"
  if [[ "${DRY_RUN}" == "1" ]]; then
    return
  fi

  printf '%s\n' "${VERSION}" > "${RELEASE_DIR}/VERSION"
  git -C "${ROOT_DIR}" rev-parse HEAD > "${RELEASE_DIR}/GIT_COMMIT" 2>/dev/null || printf 'unknown\n' > "${RELEASE_DIR}/GIT_COMMIT"

  cp "${ROOT_DIR}/deploy/docker/docker-compose.yaml" "${COMPOSE_DIR}/docker-compose.yaml"
  cp "${ROOT_DIR}/deploy/docker/docker-compose.offline.yaml" "${COMPOSE_DIR}/docker-compose.offline.yaml"
  cp "${ROOT_DIR}/deploy/docker/docker-compose.platform-node.yaml" "${COMPOSE_DIR}/docker-compose.platform-node.yaml"
  cp "${ROOT_DIR}/deploy/docker/docker-compose.runtime-node.yaml" "${COMPOSE_DIR}/docker-compose.runtime-node.yaml"
  while IFS= read -r line; do
    case "${line}" in
      CORE_API_IMAGE=*) printf 'CORE_API_IMAGE=%s\n' "${CORE_API_IMAGE}" ;;
      METADATA_SERVICE_IMAGE=*) printf 'METADATA_SERVICE_IMAGE=%s\n' "${METADATA_SERVICE_IMAGE}" ;;
      GOOSE_RUNTIME_IMAGE=*) printf 'GOOSE_RUNTIME_IMAGE=%s\n' "${GOOSE_RUNTIME_IMAGE}" ;;
      ASKONE_MCP_SERVER_IMAGE=*) printf 'ASKONE_MCP_SERVER_IMAGE=%s\n' "${ASKONE_MCP_SERVER_IMAGE}" ;;
      GOOSE_MANAGER_IMAGE=*) printf 'GOOSE_MANAGER_IMAGE=%s\n' "${GOOSE_MANAGER_IMAGE}" ;;
      WEB_IMAGE=*) printf 'WEB_IMAGE=%s\n' "${WEB_IMAGE}" ;;
      WREN_UI_VERSION=*) printf 'WREN_UI_VERSION=%s\n' "${VERSION}" ;;
      WREN_ENGINE_VERSION=*) printf 'WREN_ENGINE_VERSION=%s\n' "${VERSION}" ;;
      WREN_PRODUCT_VERSION=*) printf 'WREN_PRODUCT_VERSION=askone-%s\n' "${VERSION}" ;;
      *) printf '%s\n' "${line}" ;;
    esac
  done < "${ROOT_DIR}/deploy/docker/.env.production.amd64.example" > "${COMPOSE_DIR}/.env.production.amd64.example"
  if [[ "${INCLUDE_DOCLING_IMAGE}" == "1" ]]; then
    printf 'DOCLING_PARSER_IMAGE=%s\n' "${DOCLING_PARSER_IMAGE}" >> "${COMPOSE_DIR}/.env.production.amd64.example"
  fi
  cp "${ROOT_DIR}/scripts/load_offline_images.sh" "${SCRIPTS_DIR}/load_offline_images.sh"
  cp "${ROOT_DIR}/scripts/production-readiness-check.sh" "${SCRIPTS_DIR}/production-readiness-check.sh"
  cp "${ROOT_DIR}/docs/deploy/offline-production-package.md" "${DOCS_DIR}/offline-production-package.md"
  cp "${ROOT_DIR}/docs/deploy/production-amd64-offline.md" "${DOCS_DIR}/production-amd64-offline.md"
  cp "${ROOT_DIR}/docs/deploy/two-node-amd64-offline.md" "${DOCS_DIR}/two-node-amd64-offline.md"

  cat > "${RELEASE_DIR}/README.md" <<EOF
# AskOne offline release ${VERSION}

Target platform: ${PLATFORM}

1. Copy this directory to the offline production host.
2. Edit compose/.env.production from compose/.env.production.amd64.example.
3. Verify and load images:

   OFFLINE_EXPECTED_ARCH=${ARCH} scripts/load_offline_images.sh images/${OFFLINE_ARCHIVE_NAME}

4. Start:

   docker compose --env-file compose/.env.production \\
     -f compose/docker-compose.yaml \\
     -f compose/docker-compose.offline.yaml \\
     up -d

Read docs/production-amd64-offline.md before production rollout.
EOF
}

write_env_snapshot() {
  if [[ "${DRY_RUN}" == "1" ]]; then
    log "would write ${RELEASE_DIR}/IMAGE_ENV"
    return
  fi
  cat > "${RELEASE_DIR}/IMAGE_ENV" <<EOF
VERSION=${VERSION}
DOCKER_DEFAULT_PLATFORM=${DOCKER_DEFAULT_PLATFORM}
POSTGRES_IMAGE=${POSTGRES_IMAGE}
QDRANT_IMAGE=${QDRANT_IMAGE}
CORE_API_IMAGE=${CORE_API_IMAGE}
METADATA_SERVICE_IMAGE=${METADATA_SERVICE_IMAGE}
GOOSE_RUNTIME_IMAGE=${GOOSE_RUNTIME_IMAGE}
ASKONE_MCP_SERVER_IMAGE=${ASKONE_MCP_SERVER_IMAGE}
GOOSE_MANAGER_IMAGE=${GOOSE_MANAGER_IMAGE}
WEB_IMAGE=${WEB_IMAGE}
DOCLING_PARSER_IMAGE=${DOCLING_PARSER_IMAGE}
INCLUDE_DOCLING_IMAGE=${INCLUDE_DOCLING_IMAGE}
OFFLINE_ARCHIVE_NAME=${OFFLINE_ARCHIVE_NAME}
OFFLINE_EXPECTED_ARCH=${OFFLINE_EXPECTED_ARCH}
EOF
}

pull_base_images() {
  if [[ "${SKIP_PULL}" == "1" ]]; then
    log "skip pulling base images"
    return
  fi
  run docker pull --platform "${PLATFORM}" "${POSTGRES_IMAGE}"
  run docker pull --platform "${PLATFORM}" "${QDRANT_IMAGE}"
}

build_application_images() {
  if [[ "${SKIP_BUILD}" == "1" ]]; then
    log "skip application image build"
    return
  fi
  run docker buildx inspect --bootstrap
  run docker compose -f "${COMPOSE_FILE}" build \
    core-api \
    metadata-service \
    goose \
    askone-mcp-server \
    goose-manager \
    web
  if [[ "${INCLUDE_DOCLING_IMAGE}" == "1" ]]; then
    run docker buildx build \
      --platform "${PLATFORM}" \
      --load \
      -t "${DOCLING_PARSER_IMAGE}" \
      -f "${ROOT_DIR}/apps/docling-parser/Dockerfile" \
      "${ROOT_DIR}/apps/docling-parser"
  fi
}

package_images() {
  run env \
    OFFLINE_BUNDLE_DIR="${IMAGE_DIR}" \
    OFFLINE_ARCHIVE_NAME="${OFFLINE_ARCHIVE_NAME}" \
    OFFLINE_EXPECTED_ARCH="${OFFLINE_EXPECTED_ARCH}" \
    INCLUDE_DOCLING_IMAGE="${INCLUDE_DOCLING_IMAGE}" \
    POSTGRES_IMAGE="${POSTGRES_IMAGE}" \
    QDRANT_IMAGE="${QDRANT_IMAGE}" \
    CORE_API_IMAGE="${CORE_API_IMAGE}" \
    METADATA_SERVICE_IMAGE="${METADATA_SERVICE_IMAGE}" \
    GOOSE_RUNTIME_IMAGE="${GOOSE_RUNTIME_IMAGE}" \
    ASKONE_MCP_SERVER_IMAGE="${ASKONE_MCP_SERVER_IMAGE}" \
    GOOSE_MANAGER_IMAGE="${GOOSE_MANAGER_IMAGE}" \
    WEB_IMAGE="${WEB_IMAGE}" \
    DOCLING_PARSER_IMAGE="${DOCLING_PARSER_IMAGE}" \
    "${ROOT_DIR}/scripts/package_offline_images.sh"
}

write_checksums() {
  if [[ "${DRY_RUN}" == "1" ]]; then
    log "would write release checksums"
    return
  fi
  (
    cd "${RELEASE_DIR}"
    if command -v sha256sum >/dev/null 2>&1; then
      find . -type f \
        ! -name checksums.sha256 \
        ! -path './images/*.tar.gz' \
        -print | LC_ALL=C sort | while IFS= read -r file; do sha256sum "${file}"; done > checksums.sha256
    else
      find . -type f \
        ! -name checksums.sha256 \
        ! -path './images/*.tar.gz' \
        -print | LC_ALL=C sort | while IFS= read -r file; do shasum -a 256 "${file}"; done > checksums.sha256
    fi
  )
}

main() {
  if [[ "${PLATFORM}" != "linux/amd64" ]]; then
    printf '[offline-release] this script is for linux/amd64, got %s\n' "${PLATFORM}" >&2
    exit 1
  fi

  require_command docker
  require_command git
  if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
    printf '[offline-release] missing command: sha256sum or shasum\n' >&2
    exit 1
  fi

  log "version: ${VERSION}"
  log "platform: ${PLATFORM}"
  log "release dir: ${RELEASE_DIR}"
  log "dry run: ${DRY_RUN}"
  log "include docling image: ${INCLUDE_DOCLING_IMAGE}"

  write_release_files
  write_env_snapshot
  pull_base_images
  build_application_images
  package_images
  write_checksums

  log "release package ready: ${RELEASE_DIR}"
}

main "$@"
