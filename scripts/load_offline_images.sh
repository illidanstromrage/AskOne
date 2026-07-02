#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ARCHIVE_PATH="${1:-${OFFLINE_IMAGE_ARCHIVE:-${ROOT_DIR}/dist/offline/images/askone-offline-images.tar.gz}}"
EXPECTED_ARCH="${OFFLINE_EXPECTED_ARCH:-${2:-}}"

if [[ ! -f "${ARCHIVE_PATH}" ]]; then
  printf 'Offline image archive not found: %s\n' "${ARCHIVE_PATH}" >&2
  exit 1
fi

CHECKSUM_PATH="${ARCHIVE_PATH}.sha256"
if [[ -f "${CHECKSUM_PATH}" ]]; then
  (
    cd "$(dirname "${ARCHIVE_PATH}")"
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum -c "$(basename "${CHECKSUM_PATH}")"
    else
      shasum -a 256 -c "$(basename "${CHECKSUM_PATH}")"
    fi
  )
fi

gzip -dc "${ARCHIVE_PATH}" | docker load
printf 'Loaded images from %s\n' "${ARCHIVE_PATH}"

IMAGE_LIST_PATH="${ARCHIVE_PATH%.tar.gz}.images.txt"
if [[ -f "${IMAGE_LIST_PATH}" ]]; then
  missing=()
  while IFS= read -r image; do
    [[ -z "${image}" ]] && continue
    if ! docker image inspect "${image}" >/dev/null 2>&1; then
      missing+=("${image}")
    fi
  done < "${IMAGE_LIST_PATH}"
  if (( ${#missing[@]} > 0 )); then
    printf 'Images listed in %s were not loaded:\n' "${IMAGE_LIST_PATH}" >&2
    printf '  %s\n' "${missing[@]}" >&2
    exit 1
  fi

  if [[ -n "${EXPECTED_ARCH}" ]]; then
    wrong_arch=()
    while IFS= read -r image; do
      [[ -z "${image}" ]] && continue
      image_arch="$(docker image inspect --format '{{.Architecture}}' "${image}")"
      image_os="$(docker image inspect --format '{{.Os}}' "${image}")"
      if [[ "${image_arch}" != "${EXPECTED_ARCH}" || "${image_os}" != "linux" ]]; then
        wrong_arch+=("${image} (${image_os}/${image_arch})")
      fi
    done < "${IMAGE_LIST_PATH}"
    if (( ${#wrong_arch[@]} > 0 )); then
      printf 'Loaded images do not match expected architecture linux/%s:\n' "${EXPECTED_ARCH}" >&2
      printf '  %s\n' "${wrong_arch[@]}" >&2
      exit 1
    fi
  fi
fi
