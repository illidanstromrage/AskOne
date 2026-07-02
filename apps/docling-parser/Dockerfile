FROM python:3.11-slim-bookworm

ARG APT_MIRROR=http://mirrors.tuna.tsinghua.edu.cn/debian
ARG PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
ARG PYTORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
ARG PIP_INDEX_HOST=pypi.tuna.tsinghua.edu.cn
ARG PYTORCH_INDEX_HOST=download.pytorch.org
ARG HF_ENDPOINT=https://hf-mirror.com
ARG HF_ENDPOINT_FALLBACK=https://huggingface.co
ARG DOCLING_VERSION=2.97.0
ARG DOCLING_MODEL_PRELOAD=required

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV HF_HOME=/opt/docling-cache/huggingface
ENV HF_ENDPOINT=${HF_ENDPOINT}
ENV TORCH_HOME=/opt/docling-cache/torch
ENV DOCLING_ARTIFACTS_PATH=/opt/docling-cache/docling/models
ENV OMP_NUM_THREADS=2
ENV PORT=3400
ENV ASKDATA_ARTIFACT_DIR=/data/askone-registered-artifacts

RUN rm -f /etc/apt/sources.list.d/* \
    && printf '%s\n' \
      "deb ${APT_MIRROR} bookworm main contrib non-free non-free-firmware" \
      "deb ${APT_MIRROR} bookworm-updates main contrib non-free non-free-firmware" \
      "deb ${APT_MIRROR}-security bookworm-security main contrib non-free non-free-firmware" \
      > /etc/apt/sources.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      curl \
      git \
      libgl1 \
      libglib2.0-0 \
      procps \
      wget \
    && rm -rf /var/lib/apt/lists/*

# Build this image in a networked environment, then docker save/load it for
# offline production. The PyTorch CPU source is intentionally separate from
# PyPI because the constraints force CPU wheels and avoid CUDA packages.
COPY constraints.txt /app/constraints.txt
COPY model-cache/ /opt/docling-cache/

RUN python -m pip install --no-cache-dir \
      --index-url "$PIP_INDEX_URL" \
      ${PYTORCH_INDEX_URL:+--extra-index-url "$PYTORCH_INDEX_URL"} \
      --trusted-host "$PIP_INDEX_HOST" \
      ${PYTORCH_INDEX_HOST:+--trusted-host "$PYTORCH_INDEX_HOST"} \
      --prefer-binary \
      -c /app/constraints.txt \
      "docling==$DOCLING_VERSION"

RUN mkdir -p "$HF_HOME" "$TORCH_HOME" "$DOCLING_ARTIFACTS_PATH" \
    && if [ "$DOCLING_MODEL_PRELOAD" = "skip" ]; then \
      echo "Skipping Docling model preload"; \
    elif [ "$DOCLING_MODEL_PRELOAD" = "local" ]; then \
      echo "Using local Docling model cache from build context"; \
    elif [ -n "$(find "$HF_HOME" "$DOCLING_ARTIFACTS_PATH" -type f -print -quit)" ]; then \
      echo "Using supplied Docling model cache from build context"; \
    else \
      echo "Downloading Docling models from ${HF_ENDPOINT}"; \
      docling-tools models download \
        || if [ -n "$HF_ENDPOINT_FALLBACK" ]; then \
          echo "Retrying Docling model download from ${HF_ENDPOINT_FALLBACK}"; \
          HF_ENDPOINT="$HF_ENDPOINT_FALLBACK" docling-tools models download; \
        else \
          exit 1; \
        fi; \
    fi

COPY server.py /app/server.py

EXPOSE 3400

HEALTHCHECK --interval=10s --timeout=5s --retries=10 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["python", "/app/server.py"]
