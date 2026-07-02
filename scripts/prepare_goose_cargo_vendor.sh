#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${GOOSE_VENDOR_OUT_DIR:-${ROOT_DIR}/dist/offline/goose-cargo-vendor}"
ARCHIVE_PATH="${GOOSE_VENDOR_ARCHIVE:-${ROOT_DIR}/dist/offline/goose-cargo-vendor.tar.gz}"
GOOSE_SOURCE_DIR="${GOOSE_SOURCE_DIR:-${ROOT_DIR}/goose-v1.39.0}"

if [ ! -f "${GOOSE_SOURCE_DIR}/Cargo.toml" ]; then
  printf 'Goose source not found at %s. Set GOOSE_SOURCE_DIR to a checked-out Goose release.\n' "${GOOSE_SOURCE_DIR}" >&2
  exit 1
fi

rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

(
  cd "${GOOSE_SOURCE_DIR}"
  cargo vendor --locked --versioned-dirs "${OUT_DIR}/vendor" > "${OUT_DIR}/cargo-vendor-config.toml"
)

tar -czf "${ARCHIVE_PATH}" -C "${OUT_DIR}" vendor cargo-vendor-config.toml

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
else
  shasum -a 256 "${ARCHIVE_PATH}" > "${ARCHIVE_PATH}.sha256"
fi

printf 'Wrote %s\n' "${ARCHIVE_PATH}"
printf 'Extract vendor into %s/vendor and build with GOOSE_CARGO_BUILD_OFFLINE=true only when source rebuild is unavoidable.\n' "${GOOSE_SOURCE_DIR}"
