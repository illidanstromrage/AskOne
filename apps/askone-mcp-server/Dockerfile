FROM node:20-bookworm-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      fontconfig \
      fonts-noto-cjk \
      python3 \
      python3-pip \
      python3-venv \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
RUN npm install --omit=dev

COPY python-requirements.txt ./
RUN python3 -m venv /opt/askone-python \
    && /opt/askone-python/bin/pip install --no-cache-dir -r python-requirements.txt

COPY src ./src
COPY vendor ./vendor

ENV PORT=3300
ENV ASKDATA_PYTHON_BIN=/opt/askone-python/bin/python
ENV ASKDATA_ARTIFACTS_DIR=/tmp/askdata-artifacts
ENV MPLBACKEND=Agg

EXPOSE 3300

HEALTHCHECK --interval=10s --timeout=5s --retries=20 \
  CMD curl -fsS http://localhost:3300/health || exit 1

CMD ["node", "src/server.js"]
