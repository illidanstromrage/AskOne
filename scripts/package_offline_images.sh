#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${OFFLINE_BUNDLE_DIR:-${ROOT_DIR}/dist/offline/images}"
ARCHIVE_NAME="${OFFLINE_ARCHIVE_NAME:-askone-offline-images.tar.gz}"
ARCHIVE_PATH="${OUT_DIR}/${ARCHIVE_NAME}"
IMAGE_LIST_PATH="${OUT_DIR}/${ARCHIVE_NAME%.tar.gz}.images.txt"
MANIFEST_PATH="${OUT_DIR}/${ARCHIVE_NAME%.tar.gz}.manifest.json"

IMAGE_GROUP="${OFFLINE_IMAGE_GROUP:-all}"
INCLUDE_DOCLING_IMAGE="${INCLUDE_DOCLING_IMAGE:-0}"
EXPECTED_ARCH="${OFFLINE_EXPECTED_ARCH:-}"

platform_images=(
  "${POSTGRES_IMAGE:-postgres:15}"
  "${QDRANT_IMAGE:-qdrant/qdrant:v1.15.0}"
  "${CORE_API_IMAGE:-wren-askdata-core-api:latest}"
  "${METADATA_SERVICE_IMAGE:-wren-askdata-metadata-service:latest}"
  "${ASKONE_MCP_SERVER_IMAGE:-wren-askdata-askone-mcp-server:latest}"
  "${WEB_IMAGE:-wren-askdata-web:latest}"
)

if [[ "${INCLUDE_DOCLING_IMAGE}" == "1" ]]; then
  platform_images+=("${DOCLING_PARSER_IMAGE:-wren-askdata-docling-parser:latest}")
fi

runtime_images=(
  "${GOOSE_RUNTIME_IMAGE:-wren-askdata-goose:latest}"
  "${GOOSE_MANAGER_IMAGE:-wren-askdata-goose-manager:latest}"
)

case "${IMAGE_GROUP}" in
  all)
    images=("${platform_images[@]}" "${runtime_images[@]}")
    ;;
  platform)
    images=("${platform_images[@]}")
    ;;
  runtime)
    images=("${runtime_images[@]}")
    ;;
  *)
    printf 'Unsupported OFFLINE_IMAGE_GROUP: %s. Use all, platform, or runtime.\n' "${IMAGE_GROUP}" >&2
    exit 1
    ;;
esac

mkdir -p "${OUT_DIR}"

unique_images=()
for image in "${images[@]}"; do
  already_added=false
  for existing in "${unique_images[@]}"; do
    if [[ "${existing}" == "${image}" ]]; then
      already_added=true
      break
    fi
  done
  if [[ "${already_added}" == "false" ]]; then
    unique_images+=("${image}")
  fi
done

missing=()
for image in "${unique_images[@]}"; do
  if ! docker image inspect "${image}" >/dev/null 2>&1; then
    missing+=("${image}")
  fi
done

if (( ${#missing[@]} > 0 )); then
  printf 'Missing local Docker images. Build or pull these in a connected environment first:\n' >&2
  printf '  %s\n' "${missing[@]}" >&2
  exit 1
fi

if [[ -n "${EXPECTED_ARCH}" ]]; then
  wrong_arch=()
  for image in "${unique_images[@]}"; do
    image_arch="$(docker image inspect --format '{{.Architecture}}' "${image}")"
    image_os="$(docker image inspect --format '{{.Os}}' "${image}")"
    if [[ "${image_arch}" != "${EXPECTED_ARCH}" || "${image_os}" != "linux" ]]; then
      wrong_arch+=("${image} (${image_os}/${image_arch})")
    fi
  done
  if (( ${#wrong_arch[@]} > 0 )); then
    printf 'Images do not match expected architecture linux/%s:\n' "${EXPECTED_ARCH}" >&2
    printf '  %s\n' "${wrong_arch[@]}" >&2
    exit 1
  fi
fi

printf '%s\n' "${unique_images[@]}" > "${IMAGE_LIST_PATH}"
docker image inspect "${unique_images[@]}" > "${MANIFEST_PATH}"
docker save "${unique_images[@]}" | gzip -c > "${ARCHIVE_PATH}"

(
  cd "${OUT_DIR}"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
  else
    shasum -a 256 "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
  fi
)

printf 'Wrote %s\n' "${ARCHIVE_PATH}"
printf 'Image list: %s\n' "${IMAGE_LIST_PATH}"
printf 'Image manifest: %s\n' "${MANIFEST_PATH}"
