# syntax=docker/dockerfile:1.4

ARG RUST_VERSION=1.92

FROM rust:${RUST_VERSION}-bookworm AS builder

WORKDIR /build

ARG CARGO_BUILD_OFFLINE=false

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      build-essential \
      cmake \
      pkg-config \
      libssl-dev \
      libdbus-1-dev \
      libclang-dev \
      protobuf-compiler \
      libprotobuf-dev \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY apps/goose-runtime/cargo-offline-config.toml /tmp/cargo-offline-config.toml
COPY --from=goose_source . ./

ENV CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/build/target \
    if [ "${CARGO_BUILD_OFFLINE}" = "true" ]; then \
      cat /tmp/cargo-offline-config.toml >> .cargo/config.toml \
      && cargo build --offline --locked --release --package goose-cli; \
    else \
      cargo build --locked --release --package goose-cli; \
    fi \
    && cp /build/target/release/goose /tmp/goose

FROM debian:bookworm-slim

ARG GOOSE_VERSION=1.39.0
ARG GOOSE_RUNTIME_INCLUDE_GIT=false
ARG GOOSE_RUNTIME_INCLUDE_PYTHON_PACKAGING=false

LABEL askdata.runtime="goose" \
      askdata.runtimeMode="native_goose" \
      askdata.nativeGooseInstalled="true" \
      askdata.gooseVersion="${GOOSE_VERSION}" \
      askdata.sessionStoragePath="/home/goose/.local/share/goose" \
      askdata.configStoragePath="/home/goose/.config/goose"

RUN runtime_packages="ca-certificates curl fontconfig fonts-noto-cjk libdbus-1-3 libglib2.0-0 libgl1 libgomp1 libssl3 libxcb1 nodejs npm poppler-utils python3 python3-pip python3-venv tesseract-ocr tesseract-ocr-chi-sim tesseract-ocr-eng" \
    && if [ "${GOOSE_RUNTIME_INCLUDE_GIT}" = "true" ]; then runtime_packages="${runtime_packages} git"; fi \
    && if [ "${GOOSE_RUNTIME_INCLUDE_PYTHON_PACKAGING}" = "true" ]; then runtime_packages="${runtime_packages} python3-pip python3-venv"; fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends ${runtime_packages} \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /tmp/goose /usr/local/bin/goose
COPY apps/askone-mcp-server/python-requirements.txt /tmp/askone-python-requirements.txt
COPY apps/askone-mcp-server/python-optional-requirements.txt /tmp/askone-python-optional-requirements.txt
COPY apps/goose-runtime/vendor/python-wheels /tmp/askone-python-wheels
COPY apps/goose-runtime/vendor/pypdfium2-src /opt/askone-vendor/pypdfium2-src

RUN python3 -m venv /opt/askone-python \
    && /opt/askone-python/bin/pip install --no-index --find-links=/tmp/askone-python-wheels -r /tmp/askone-python-requirements.txt pypdfium2 \
    && while IFS= read -r requirement; do \
      case "$requirement" in ''|\#*) continue ;; esac; \
      /opt/askone-python/bin/pip install --no-index --find-links=/tmp/askone-python-wheels "$requirement" \
        || echo "[askone-runtime] optional Python package not installed: $requirement"; \
    done < /tmp/askone-python-optional-requirements.txt \
    && rm -rf /tmp/askone-python-requirements.txt /tmp/askone-python-optional-requirements.txt /tmp/askone-python-wheels

WORKDIR /opt/askone-mcp-server
COPY apps/askone-mcp-server/package.json apps/askone-mcp-server/package-lock.json* ./
RUN npm install --omit=dev
COPY apps/askone-mcp-server/src ./src
COPY apps/askone-mcp-server/vendor ./vendor

RUN useradd -m -u 1000 -s /bin/bash goose \
    && mkdir -p /home/goose/.config/goose \
      /home/goose/.local/share/goose \
      /home/goose/.agents/skills \
      /opt/askone-skills \
      /workspace \
      /workspace/sessions \
    && chown -R goose:goose /home/goose /workspace

COPY --chown=goose:goose apps/goose-runtime/skills /opt/askone-skills
COPY apps/goose-runtime/start.sh /usr/local/bin/askone-goose-start
COPY --chmod=755 apps/goose-runtime/bin/askone-pdf-extract.py /usr/local/bin/askone-pdf-extract
RUN chmod +x /usr/local/bin/askone-goose-start \
    && chown -R goose:goose /opt/askone-mcp-server

ENV HOME=/home/goose
ENV PATH="/opt/askone-python/bin:/usr/local/bin:${PATH}"
ENV PORT=3100
ENV ASKONE_EXECUTION_MCP_PORT=3310
ENV ASKONE_WEB_MCP_ENDPOINT=http://web:3000/api/internal/mcp
ENV ASKONE_WEB_ARTIFACT_ENDPOINT=http://web:3000/api/internal/artifacts/register
ENV ASKDATA_ARTIFACTS_DIR=/workspace/.askone-artifacts
ENV ASKDATA_REGISTERED_ARTIFACT_DIR=/data/askone-registered-artifacts
ENV ASKDATA_PYTHON_BIN=/opt/askone-python/bin/python
ENV ASKDATA_EXECUTION_SOURCE=goose-project-container
ENV ASKONE_SKILL_CATALOG_DIR=/opt/askone-skills
ENV GOOSE_CONTEXT_STRATEGY=summarize
ENV GOOSE_AUTO_COMPACT_THRESHOLD=0.7
ENV GOOSE_DISABLE_SESSION_NAMING=true
ENV CONTEXT_FILE_NAMES='[".goosehints","AGENTS.md"]'

USER goose
WORKDIR /workspace

EXPOSE 3100 3310

HEALTHCHECK --interval=10s --timeout=5s --retries=20 \
  CMD curl -fsS http://localhost:3100/health || exit 1

CMD ["askone-goose-start"]
