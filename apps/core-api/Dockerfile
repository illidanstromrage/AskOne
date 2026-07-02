FROM python:3.12.0-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple \
    PIP_TRUSTED_HOST=pypi.tuna.tsinghua.edu.cn \
    RUSTUP_DIST_SERVER=https://rsproxy.cn \
    RUSTUP_UPDATE_ROOT=https://rsproxy.cn/rustup \
    CARGO_REGISTRIES_CRATES_IO_PROTOCOL=sparse

WORKDIR /app

RUN rm -f /etc/apt/sources.list.d/* \
    && printf '%s\n' \
    'deb https://mirrors.tuna.tsinghua.edu.cn/debian bookworm main contrib non-free non-free-firmware' \
    'deb https://mirrors.tuna.tsinghua.edu.cn/debian bookworm-updates main contrib non-free non-free-firmware' \
    'deb https://mirrors.tuna.tsinghua.edu.cn/debian-security bookworm-security main contrib non-free non-free-firmware' \
    > /etc/apt/sources.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends build-essential curl pkg-config libssl-dev \
    && curl https://sh.rustup.rs -sSf | sh -s -- -y \
    && rm -rf /var/lib/apt/lists/*

ENV PATH="/root/.cargo/bin:${PATH}"

RUN mkdir -p /root/.cargo \
    && printf '%s\n' \
    '[source.crates-io]' \
    'replace-with = "rsproxy-sparse"' \
    '' \
    '[source.rsproxy-sparse]' \
    'registry = "sparse+https://rsproxy.cn/index/"' \
    '' \
    '[registries.crates-io]' \
    'protocol = "sparse"' \
    '' \
    '[net]' \
    'git-fetch-with-cli = true' \
    > /root/.cargo/config.toml

COPY packages/wren-core /app/packages/wren-core
COPY apps/core-api /app/apps/core-api

RUN pip install --no-cache-dir -e /app/packages/wren-core/wren-core-py \
    && pip install --no-cache-dir -e /app/packages/wren-core/wren \
    && pip install --no-cache-dir -e /app/apps/core-api

EXPOSE 8000

CMD ["uvicorn", "wren_core_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
