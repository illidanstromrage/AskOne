# AskOne Offline Deployment

更完整的生产离线交付包清单见 `docs/deploy/offline-production-package.md`。
生产 Docker 集群部署方案见 `docs/deploy/production-docker-cluster.md`。

AskOne deployment is designed for intranet servers with no Internet access.
Build and package everything in a connected environment first; production
servers should only load prepared Docker images and runtime assets.

## Connected Build Environment

When Goose data-analysis attachments need OCR/image/PDF-table support offline,
prepare the optional Python wheelhouse before building images:

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 scripts/build_goose_optional_wheels.sh
```

This bundles `pdfplumber`, `opencv-python-headless`, `tesserocr`, `pytesseract`,
and their runtime dependencies under
`apps/goose-runtime/vendor/python-wheels/` so the Goose runtime image can install
them with `pip --no-index`. `tesserocr` is the preferred OCR binding;
`pytesseract` is included as a compatibility fallback. Build any additional
target architecture, such as `linux/arm64`, on the connected build machine as
well. Do not run `pip install` on the offline server.

Core spreadsheet support is part of the Goose runtime wheelhouse as well:
`openpyxl` handles XLSX/XLSM and `xlrd` handles legacy Excel `.xls`. When adding
or upgrading Python packages, update the runtime profile requirements, refresh
the offline wheels on the connected build machine, rebuild the Goose runtime
image, and roll it out as a new runtime image version.

Build the stack images:

```bash
docker compose -f deploy/docker/docker-compose.yaml build
```

Package all required images:

```bash
scripts/package_offline_images.sh
```

The script writes:

```text
dist/offline/images/askone-offline-images.tar.gz
dist/offline/images/askone-offline-images.tar.gz.sha256
dist/offline/images/images.txt
```

For Goose source rebuild fallback only, prepare Cargo vendor dependencies:

```bash
scripts/prepare_goose_cargo_vendor.sh
```

The preferred deployment path is still to ship the final Goose runtime image,
not to compile Goose on the intranet server.

## Offline Server

Load the prepared images:

```bash
scripts/load_offline_images.sh dist/offline/images/askone-offline-images.tar.gz
```

Start the stack without build or pull:

```bash
docker compose \
  -f deploy/docker/docker-compose.yaml \
  -f deploy/docker/docker-compose.offline.yaml \
  up -d
```

`deploy/docker/docker-compose.offline.yaml` sets `pull_policy: never` and
removes build definitions for services that normally build from local
Dockerfiles. Missing images should be treated as packaging errors.

## Image Names

The image names are controlled through `.env`:

```text
POSTGRES_IMAGE=postgres:15
QDRANT_IMAGE=qdrant/qdrant:v1.15.0
CORE_API_IMAGE=wren-askdata-core-api:latest
METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:latest
GOOSE_RUNTIME_IMAGE=wren-askdata-goose:latest
ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:latest
GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:latest
WEB_IMAGE=wren-askdata-web:latest
```

Keep the same values in the connected build environment and the offline server
environment.
