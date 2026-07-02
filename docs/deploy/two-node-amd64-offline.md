# AskOne Two-Node AMD64 Offline Deployment

This guide describes the recommended two-node production deployment for an
offline x86_64/amd64 Docker environment.

## Target Topology

```text
Node A: platform node
  - nginx or ingress
  - web
  - core-api
  - metadata-service
  - askone-mcp-server
  - ask lite service
  - postgres
  - qdrant
  - artifact volume

Node B: runtime node
  - goose
  - goose-manager
  - dynamic Goose runtime containers created by goose-manager
  - Docker socket mounted only into goose-manager
```

Keep `goose-manager` and the dynamic Goose containers on the same server. The
current manager controls the local Docker daemon through `/var/run/docker.sock`,
so the containers it starts are created on that same Docker host.

## Release Version

Recommended version format:

```text
2026.06.23-001-amd64
```

Record the exact Git commit with every release:

```text
e694f34e6ac389c2f63497053c80cdfd254e8689
```

## Build Machine

Run these commands on a connected build machine. Do not build, pull, install, or
download dependencies on production servers.

Prefer an x86_64/amd64 build host or CI runner for routine production releases.
Building `linux/amd64` images on an arm64 workstation through QEMU works, but the
Goose runtime image can take several hours because it compiles a large Rust and
Python runtime stack.

```bash
git checkout dev
git pull origin dev
git rev-parse HEAD
```

Set fixed image tags:

```bash
export VERSION=2026.06.23-001-amd64
export DOCKER_DEFAULT_PLATFORM=linux/amd64

export CORE_API_IMAGE=wren-askdata-core-api:${VERSION}
export METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:${VERSION}
export GOOSE_RUNTIME_IMAGE=wren-askdata-goose:${VERSION}
export ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:${VERSION}
export GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:${VERSION}
export WEB_IMAGE=wren-askdata-web:${VERSION}
export OFFLINE_ARCHIVE_NAME=askone-offline-images-${VERSION}.tar.gz
```

For a full one-command release package, use:

```bash
VERSION=2026.06.23-001-amd64 scripts/prepare_amd64_offline_release.sh
```

Use `DRY_RUN=1` to print the build/package plan without pulling or building.

Pull amd64 base images:

```bash
docker pull --platform linux/amd64 postgres:15
docker pull --platform linux/amd64 qdrant/qdrant:v1.15.0
```

Build amd64 application images:

```bash
docker compose -f deploy/docker/docker-compose.yaml build \
  core-api \
  metadata-service \
  goose \
  askone-mcp-server \
  goose-manager \
  web
```

Package the offline image archive:

```bash
scripts/package_offline_images.sh
```

The archive is written to:

```text
dist/offline/images/askone-offline-images-2026.06.23-001-amd64.tar.gz
dist/offline/images/askone-offline-images-2026.06.23-001-amd64.tar.gz.sha256
dist/offline/images/askone-offline-images-2026.06.23-001-amd64.images.txt
```

Release checksum:

```text
9d31783747bba700d05a1fe72f87fa9b650fde1baf14e0fdb155beed8bde51e2  askone-offline-images-2026.06.23-001-amd64.tar.gz
```

Use the same full image archive on both nodes. The platform node also runs the
Ask Lite service from `wren-askdata-goose`, so a platform-only archive must
still include the Goose runtime image.

## Node A: Platform Environment

Create `compose/.env.production.platform`:

```env
COMPOSE_PROJECT_NAME=askone-platform

POSTGRES_IMAGE=postgres:15
QDRANT_IMAGE=qdrant/qdrant:v1.15.0
CORE_API_IMAGE=wren-askdata-core-api:2026.06.23-001-amd64
METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:2026.06.23-001-amd64
GOOSE_RUNTIME_IMAGE=wren-askdata-goose:2026.06.23-001-amd64
ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:2026.06.23-001-amd64
WEB_IMAGE=wren-askdata-web:2026.06.23-001-amd64

DB_TYPE=pg
POSTGRES_USER=askone
POSTGRES_PASSWORD=<strong-password>
POSTGRES_DB=askone
PG_URL=postgres://askone:<strong-password>@postgres:5432/askone
METADATA_DATABASE_URL=postgresql://askone:<strong-password>@postgres:5432/askone
WREN_METADATA_SERVICE_TOKEN=<strong-random-token>
INTERNAL_MCP_TOKEN=<same-token-on-both-nodes>

BOOTSTRAP_ADMIN_USERNAME=admin
BOOTSTRAP_ADMIN_PASSWORD=<strong-initial-password>
BOOTSTRAP_ADMIN_NAME=AskOne Admin
AUTH_COOKIE_SECURE=true
TELEMETRY_ENABLED=false

GOOSE_API_ENDPOINT=http://<runtime-node-ip>:3100
GOOSE_MANAGER_ENDPOINT=http://<runtime-node-ip>:3200
GOOSE_RUNTIME_ACCESS_MODE=manager-proxy
ASK_NATIVE_GOOSE_API_ENDPOINT=http://ask:3100

OPENAI_BASE_URL=http://<intranet-llm-gateway>/v1
OPENAI_API_KEY=<llm-api-key>
GENERATION_MODEL=<model-name>
```

Start platform services:

```bash
docker compose \
  --env-file compose/.env.production.platform \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  -f compose/docker-compose.platform-node.yaml \
  --profile platform-node-only \
  up -d
```

## Node B: Runtime Environment

Create `compose/.env.production.runtime`:

```env
COMPOSE_PROJECT_NAME=askone-runtime

GOOSE_RUNTIME_IMAGE=wren-askdata-goose:2026.06.23-001-amd64
GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:2026.06.23-001-amd64

INTERNAL_MCP_TOKEN=<same-token-on-both-nodes>

ASKONE_WEB_MCP_ENDPOINT=http://<platform-node-ip>:3000/api/internal/mcp
ASKONE_WEB_ARTIFACT_ENDPOINT=http://<platform-node-ip>:3000/api/internal/artifacts/register

GOOSE_PORT=3100
GOOSE_MANAGER_PORT=3200
DOCKER_NETWORK=askone-runtime_default

GOOSE_PROVIDER=openai
OPENAI_BASE_URL=http://<intranet-llm-gateway>/v1
OPENAI_API_KEY=<llm-api-key>
GENERATION_MODEL=<model-name>

GOOSE_IDLE_TIMEOUT_MS=1800000
GOOSE_WARM_POOL_ENABLED=true
GOOSE_MAX_CONTAINERS_PER_USER=0
GOOSE_RUNTIME_MEMORY_BYTES=8589934592
GOOSE_RUNTIME_PIDS_LIMIT=512

ASKDATA_PYTHON_TIMEOUT_MS=900000
ASKDATA_ARTIFACT_DOWNLOAD_TIMEOUT_MS=900000
```

Start runtime services:

```bash
docker compose \
  --env-file compose/.env.production.runtime \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  -f compose/docker-compose.runtime-node.yaml \
  --profile runtime-node-only \
  up -d
```

## Offline Loading

Run on both nodes:

```bash
sha256sum -c images/askone-offline-images-2026.06.23-001-amd64.tar.gz.sha256
scripts/load_offline_images.sh images/askone-offline-images-2026.06.23-001-amd64.tar.gz
```

Verify no build context remains active in the final production config:

```bash
docker compose \
  --env-file compose/.env.production.platform \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  -f compose/docker-compose.platform-node.yaml \
  --profile platform-node-only \
  config | grep -E "image|build|pull_policy"
```

## Network Requirements

Allow only these internal paths:

```text
User -> Node A nginx/web:443
Node A web -> Node B goose:3100
Node A web -> Node B goose-manager:3200
Node B goose/goose-manager -> Node A web:3000
Node B goose dynamic containers -> Node A web:3000
Both nodes -> intranet LLM gateway
```

Do not expose Postgres, Qdrant, MCP, Goose, or Goose Manager to public networks.

## Health Checks

Node A:

```bash
curl -fsS http://127.0.0.1:3000/login
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8090/health
curl -fsS http://127.0.0.1:3110/health
curl -fsS http://127.0.0.1:3300/health
```

Node B:

```bash
curl -fsS http://127.0.0.1:3100/health
curl -fsS http://127.0.0.1:3200/health
```

Cross-node checks:

```bash
# Run on Node A
curl -fsS http://<runtime-node-ip>:3100/health
curl -fsS http://<runtime-node-ip>:3200/health

# Run on Node B
curl -fsS http://<platform-node-ip>:3000/login
```

## Acceptance Checklist

- All containers are running or healthy.
- Web login works through HTTPS.
- The initial admin password has been changed.
- Project LLM profile is configured and reachable from both nodes.
- Ordinary Ask can query project data and show SQL/result/result card.
- Ask+ can create a session, stop a session, and start a new session.
- Goose Manager can create and recycle a dynamic runtime container.
- Generated artifacts can be downloaded from Web.
- `INTERNAL_MCP_TOKEN` is identical on both nodes.
- Logs can be correlated with `correlationId`, `sessionId`, and `runtimeKey`.
