# 离线生产环境交付包清单

生产环境无公网时，现场不应执行 `docker build`、`docker pull`、`yarn install`、`pip install`、`cargo build`。所有依赖必须在联网构建机准备好，生产服务器只负责加载镜像、放置配置、启动服务和验收。

## 1. 推荐交付包结构

```text
askone-offline-release-<version>/
  README.md
  VERSION
  checksums.sha256
  images/
    askone-offline-images-<version>-<arch>.tar.gz
    askone-offline-images-<version>-<arch>.tar.gz.sha256
    images.txt
  compose/
    docker-compose.yaml
    docker-compose.offline.yaml
    config.production.yaml
    .env.production.example
  scripts/
    load_offline_images.sh
    production-readiness-check.sh
  nginx/
    askone.conf
  certs/
    README.md
  docs/
    production-docker-cluster.md
    offline-production-package.md
```

如果现场 Docker/Compose 也不能联网安装，还要额外准备：

```text
runtime/
  docker-engine-<os>-<arch>.tgz 或操作系统离线安装包
  docker-compose-plugin-<version>-<arch>
```

## 2. 必备镜像

当前 Compose 需要这些镜像：

```text
postgres:15
qdrant/qdrant:v1.15.0
wren-askdata-core-api:<version>
wren-askdata-metadata-service:<version>
wren-askdata-goose:<version>
wren-askdata-askone-mcp-server:<version>
wren-askdata-goose-manager:<version>
wren-askdata-web:<version>
```

不要在生产使用 `latest`。发布时统一使用版本号，例如：

```text
2026.06.02-001
```

## 3. 联网构建机打包

推荐直接使用 amd64 离线发布脚本：

```bash
export VERSION=2026.06.29-001-amd64
export DOCKER_PLATFORM=linux/amd64
scripts/prepare_amd64_offline_release.sh
```

先模拟、不实际构建：

```bash
DRY_RUN=1 VERSION=2026.06.29-001-amd64 scripts/prepare_amd64_offline_release.sh
```

脚本会生成完整发布目录：

```text
dist/offline/releases/askone-offline-release-2026.06.29-001-amd64/
```

下面是手工打包方式，适合排查或自定义流水线。

如果需要 Goose 数据分析附件在离线生产中处理图片、扫描件或 PDF 表格，
先在联网构建机准备 OCR/图片处理 optional wheels：

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 scripts/build_goose_optional_wheels.sh
```

Apple Silicon 本地离线镜像可另外准备 arm64 wheels：

```bash
DOCKER_DEFAULT_PLATFORM=linux/arm64 scripts/build_goose_optional_wheels.sh
```

确认 `apps/goose-runtime/vendor/python-wheels/` 中包含核心表格依赖
`openpyxl`、`xlrd`，以及可选增强包 `pdfplumber`、
`opencv_python_headless`、`tesserocr`、`pytesseract` 和
`pdfminer_six` / `cryptography` 等依赖后，再构建 Goose runtime 镜像。
OCR 优先使用 `tesserocr`，`pytesseract` 只作为兼容兜底。生产服务器不应
执行 `pip install` 或重新下载这些包。

在联网构建机完成镜像构建：

```bash
docker compose -f deploy/docker/docker-compose.yaml build
```

设置发布 tag 后打包。示例：

```bash
export CORE_API_IMAGE=wren-askdata-core-api:2026.06.02-001
export METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:2026.06.02-001
export GOOSE_RUNTIME_IMAGE=wren-askdata-goose:2026.06.02-001
export ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:2026.06.02-001
export GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:2026.06.02-001
export WEB_IMAGE=wren-askdata-web:2026.06.02-001
export OFFLINE_ARCHIVE_NAME=askone-offline-images-2026.06.02-001-amd64.tar.gz
export OFFLINE_EXPECTED_ARCH=amd64

scripts/package_offline_images.sh
```

脚本会生成：

```text
dist/offline/images/askone-offline-images-2026.06.02-001-amd64.tar.gz
dist/offline/images/askone-offline-images-2026.06.02-001-amd64.tar.gz.sha256
dist/offline/images/askone-offline-images-2026.06.02-001-amd64.images.txt
dist/offline/images/askone-offline-images-2026.06.02-001-amd64.manifest.json
```

## 4. 需要随包提供的配置

生产 `.env.production` 由运维按现场实际值生成，不入 Git。至少包括：

```env
COMPOSE_PROJECT_NAME=askone

POSTGRES_IMAGE=postgres:15
QDRANT_IMAGE=qdrant/qdrant:v1.15.0
CORE_API_IMAGE=wren-askdata-core-api:2026.06.02-001
METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:2026.06.02-001
GOOSE_RUNTIME_IMAGE=wren-askdata-goose:2026.06.02-001
ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:2026.06.02-001
GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:2026.06.02-001
WEB_IMAGE=wren-askdata-web:2026.06.02-001

DB_TYPE=pg
PG_URL=postgres://<user>:<password>@postgres:5432/<db>
METADATA_DATABASE_URL=postgresql://<user>:<password>@postgres:5432/<db>
WREN_METADATA_SERVICE_TOKEN=<strong-random-token>
INTERNAL_MCP_TOKEN=<strong-random-token>

BOOTSTRAP_ADMIN_USERNAME=<admin-username>
BOOTSTRAP_ADMIN_PASSWORD=<strong-initial-password>
BOOTSTRAP_ADMIN_NAME=AskOne Admin
AUTH_COOKIE_SECURE=true

GOOSE_PROVIDER=openai
OPENAI_BASE_URL=<intranet-llm-base-url>
OPENAI_API_KEY=<intranet-llm-key>
GENERATION_MODEL=<model-name>

TELEMETRY_ENABLED=false
POSTHOG_API_KEY=
POSTHOG_HOST=
```

如果生产环境使用内网大模型网关，`OPENAI_BASE_URL` 或 `ANTHROPIC_BASE_URL` 必须能从 `goose`、`goose-manager` 和 `web` 容器访问。

## 5. 现场加载和启动

校验镜像包：

```bash
sha256sum -c images/askone-offline-images-<version>-<arch>.tar.gz.sha256
```

加载镜像：

```bash
scripts/load_offline_images.sh images/askone-offline-images-<version>-<arch>.tar.gz
```

启动：

```bash
docker compose \
  --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  up -d
```

确认镜像不会拉公网：

```bash
docker compose \
  --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  config | grep -E "pull_policy|build|image"
```

## 6. 数据和文件持久化

必须持久化：

```text
postgres-data       平台元数据、用户、配置、会话
qdrant-data         语义索引
goose-native-data   Goose session/runtime 数据
goose-native-config Goose 配置
askone-artifacts    PPT/Word/Excel/图片/附件产物
```

多节点生产时，`askone-artifacts` 不建议使用单机 named volume，建议换成：

- NFS/共享存储
- MinIO/S3
- 企业对象存储

否则 Web、Goose、MCP 分布到不同节点时，artifact 下载可能找不到文件。

## 7. 必须准备的外部材料

- 域名和 HTTPS 证书。
- 反向代理配置，包含上传大小、流式响应和长超时。
- 内网 LLM 网关地址、模型名和密钥。
- 生产数据库密码和初始化管理员密码。
- 备份目录或备份策略。
- 服务器 Docker/Compose 离线安装包。
- 离线镜像包和校验和。
- 发布版本号和 Git commit SHA。

## 8. 离线验收

启动后检查：

```bash
docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  ps
```

健康检查：

```bash
curl http://127.0.0.1:3000/api/auth/me
curl http://127.0.0.1:8000/health
curl http://127.0.0.1:8090/health
curl http://127.0.0.1:3100/health
curl http://127.0.0.1:3110/health
curl http://127.0.0.1:3200/health
curl http://127.0.0.1:3300/health
```

业务 smoke：

- 登录。
- 新建/切换项目。
- 配置数据源。
- 快速问数执行一个只读查询。
- 深度分析询问“有哪些数据”。
- 生成一个 Word 或 PPT，并确认产物能下载。
- 上传附件并确认不会一直停留在“解析中”。
- 上传图片或扫描 PDF 时选择“数据分析”，让 Goose 通过 `askdata.python`
  检查 `PIL`、`pdfplumber`、`cv2`、`tesserocr` import 是否可用，并确认不会
  尝试联网安装 Python 包。
- 查看容器管理和执行审计。

## 9. 不建议现场做的事

- 不在生产服务器 `docker build`。
- 不在生产服务器 `pip install`、`yarn install`、`cargo build`。
- 不使用 `latest` 作为生产镜像 tag。
- 不把 `.env.production` 提交到 Git。
- 不让 Goose Manager 在未受控的 Docker 主机上无限制创建容器。
