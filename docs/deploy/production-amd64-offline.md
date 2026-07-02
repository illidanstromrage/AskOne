# AskOne 生产无网络 x86_64 离线部署说明

本文档面向单机或一体化生产部署：生产服务器是 x86_64/amd64，不能访问公网；镜像在联网构建机准备好，现场只做校验、加载、配置和启动。双节点部署参考 `docs/deploy/two-node-amd64-offline.md`。

## 1. 结论

生产无网络部署不要在现场执行 `docker build`、`docker pull`、`yarn install`、`pip install` 或 `cargo build`。正确流程是：

1. 在联网构建机生成 `linux/amd64` 镜像。
2. 导出 `askone-offline-images-<version>-amd64.tar.gz`。
3. 连同 compose、env 示例、脚本和文档一起拷贝到生产服务器。
4. 生产服务器校验 sha256，`docker load`，再用 offline compose 启动。

如果构建机是 Apple Silicon 或其他 arm64 机器，必须显式指定 `linux/amd64`。当前本机 arm64 的 `latest` 镜像不能直接用于 x86 生产。

## 2. 交付物

推荐发布包结构由脚本生成：

```text
dist/offline/releases/askone-offline-release-<version>/
  README.md
  VERSION
  GIT_COMMIT
  IMAGE_ENV
  checksums.sha256
  images/
    askone-offline-images-<version>.tar.gz
    askone-offline-images-<version>.tar.gz.sha256
    askone-offline-images-<version>.images.txt
    askone-offline-images-<version>.manifest.json
  compose/
    docker-compose.yaml
    docker-compose.offline.yaml
    docker-compose.platform-node.yaml
    docker-compose.runtime-node.yaml
    .env.production.amd64.example
  scripts/
    load_offline_images.sh
    production-readiness-check.sh
  docs/
    production-amd64-offline.md
    offline-production-package.md
    two-node-amd64-offline.md
```

生产服务器只需要这个目录和 Docker/Compose 离线安装包。

## 3. 构建机要求

推荐使用 x86_64 Linux 构建机或 CI runner。arm64 Mac 可以用 QEMU 模拟构建 amd64，但 Goose runtime 会慢很多。

构建机需要：

```text
Docker Engine / Docker Desktop
Docker Buildx
Docker Compose plugin
Git
可访问 Docker Hub 或公司镜像仓库
可访问 npm / pip / cargo / Debian apt 镜像源
```

arm64 构建机第一次构建 amd64 前，先确认 buildx 可用：

```bash
docker buildx inspect --bootstrap
docker run --rm --platform linux/amd64 debian:bookworm-slim uname -m
```

第二条应输出 `x86_64`。如果无法运行，先在构建机安装 binfmt/QEMU 支持。

## 4. 模拟生成计划

在仓库根目录运行 dry-run，不会拉取、构建或写入发布包：

```bash
cd askone-platform

DRY_RUN=1 \
VERSION=2026.06.29-001-amd64 \
scripts/prepare_amd64_offline_release.sh
```

dry-run 会打印完整动作，包括：

- 拉取 `postgres:15`、`qdrant/qdrant:v1.15.0` 的 amd64 镜像。
- 构建 `core-api`、`metadata-service`、`goose`、`askone-mcp-server`、`goose-manager`、`web`。
- 打包 amd64 镜像并生成 manifest。
- 复制 compose、脚本和部署文档。

## 5. 正式生成 x86 离线包

设置固定版本号。不要使用 `latest` 发生产。

```bash
export VERSION=2026.06.29-001-amd64
export DOCKER_PLATFORM=linux/amd64
```

如果 Goose 的 Python 分析能力有新增依赖，先准备 amd64 wheels：

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 scripts/build_goose_optional_wheels.sh
```

生成离线发布包：

```bash
scripts/prepare_amd64_offline_release.sh
```

如果要把预留的 Docling 解析服务也放进离线包：

```bash
INCLUDE_DOCLING_IMAGE=1 scripts/prepare_amd64_offline_release.sh
```

Docling 镜像很大，且需要模型缓存。只有生产确实要启用 `ATTACHMENT_DOCLING_ENABLED=true` 时才建议包含。

脚本会强制校验镜像架构：

```bash
OFFLINE_EXPECTED_ARCH=amd64 scripts/package_offline_images.sh
```

如果误把 arm64 镜像打进包，脚本会失败并列出错误镜像。

## 6. 构建后检查

检查镜像清单：

```bash
release_dir=dist/offline/releases/askone-offline-release-2026.06.29-001-amd64
cat "$release_dir/images/askone-offline-images-2026.06.29-001-amd64.images.txt"
```

必须包含：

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

检查 manifest 架构：

```bash
grep -E '"Architecture": "amd64"|"Os": "linux"' \
  "$release_dir/images/askone-offline-images-2026.06.29-001-amd64.manifest.json"
```

校验镜像包：

```bash
cd "$release_dir/images"
sha256sum -c askone-offline-images-2026.06.29-001-amd64.tar.gz.sha256
```

## 7. 传输到生产服务器

把整个发布目录拷贝到生产服务器，例如：

```bash
rsync -av dist/offline/releases/askone-offline-release-2026.06.29-001-amd64/ \
  ops@<prod-host>:/opt/askone/releases/2026.06.29-001-amd64/
```

生产服务器目录建议：

```text
/opt/askone/
  current -> /opt/askone/releases/2026.06.29-001-amd64
  releases/
  backups/
  logs/
```

切换当前版本：

```bash
ln -sfn /opt/askone/releases/2026.06.29-001-amd64 /opt/askone/current
cd /opt/askone/current
```

## 8. 生产服务器准备

生产服务器需要提前离线安装：

```text
Docker Engine
Docker Compose plugin
gzip
sha256sum 或 shasum
curl
```

建议资源：

```text
CPU: 16 core 起
内存: 64 GB 起
磁盘: 300 GB 起，SSD
系统: x86_64 Linux
```

端口默认：

```text
3000  web
8000  core-api
8090  metadata-service
5432  postgres
6333  qdrant
3100  goose
3110  ask lite
3200  goose-manager
3300  askone-mcp-server
```

生产建议只对用户网暴露 HTTPS/Web 入口，其余端口限制在内网或本机。

## 9. 配置生产 env

复制并编辑：

```bash
cp compose/.env.production.amd64.example compose/.env.production
vi compose/.env.production
```

至少修改：

```env
POSTGRES_USER=askone
POSTGRES_PASSWORD=<strong-db-password>
POSTGRES_DB=askone
PG_URL=postgres://askone:<strong-db-password>@postgres:5432/askone
METADATA_DATABASE_URL=postgresql://askone:<strong-db-password>@postgres:5432/askone

WREN_METADATA_SERVICE_TOKEN=<strong-random-token>
INTERNAL_MCP_TOKEN=<strong-random-token>
MCP_CONTEXT_TOKEN_SECRET=<strong-random-token>

BOOTSTRAP_ADMIN_USERNAME=admin
BOOTSTRAP_ADMIN_PASSWORD=<strong-initial-password>
AUTH_COOKIE_SECURE=true

OPENAI_BASE_URL=http://<intranet-llm-gateway>/v1
OPENAI_API_KEY=<llm-key>
GENERATION_MODEL=<model-name>
```

注意：`POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB` 必须和 `PG_URL`、`METADATA_DATABASE_URL` 保持一致。已有外部数据库时，可以不启动 compose 内的 Postgres，但要相应调整 compose 或网络策略。

## 10. 加载镜像

在生产服务器执行：

```bash
cd /opt/askone/current

OFFLINE_EXPECTED_ARCH=amd64 \
scripts/load_offline_images.sh images/askone-offline-images-2026.06.29-001-amd64.tar.gz
```

加载脚本会自动：

- 校验 `.sha256`。
- `docker load` 镜像。
- 按 `.images.txt` 确认镜像全部存在。
- 校验镜像是 `linux/amd64`。

## 11. 启动

先渲染最终配置，确认没有 build 和 pull：

```bash
docker compose \
  --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  config | grep -E 'image:|build:|pull_policy:'
```

`build:` 不应该出现；`pull_policy` 应该是 `never`。

启动：

```bash
docker compose \
  --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  up -d
```

查看状态：

```bash
docker compose \
  --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  ps
```

## 12. 健康检查

基础接口：

```bash
curl -fsS http://127.0.0.1:3000/login >/dev/null
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8090/health
curl -fsS http://127.0.0.1:3100/health
curl -fsS http://127.0.0.1:3110/health
curl -fsS http://127.0.0.1:3200/health
curl -fsS http://127.0.0.1:3300/health
```

可运行快速检查：

```bash
SKIP_ASK_SMOKE=1 \
SKIP_ASK_PLUS_ENTERPRISE_SMOKE=1 \
SKIP_PERMISSION_SMOKE=1 \
scripts/production-readiness-check.sh
```

如果生产服务器没有 yarn/node 源码环境，先跳过业务 smoke，在浏览器做人工验收。

## 13. 业务验收

上线前至少验证：

- 登录成功，首次登录后修改管理员密码。
- 配置中心能保存模型供应商、项目 MCP、skill 和工具策略。
- 普通问数能回答“有哪些数据”。
- 普通问数能执行一个只读 SQL，结果表格和结果卡片正常。
- 深度分析能创建项目容器，回答中能看到执行过程。
- 深度分析能生成图表，并下载产物。
- Word/PPT/Excel 产物能生成和下载。
- 附件上传常用格式可解析：csv、xlsx、xls、txt、md、pdf、docx、pptx、png/jpg。
- 容器管理能看到平台容器和动态容器，动态容器能手动停止。
- API 管理能看到问数统计、执行明细和错误。

## 14. 回滚

保留上一个发布目录。回滚步骤：

```bash
cd /opt/askone/current
docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  down

ln -sfn /opt/askone/releases/<previous-version> /opt/askone/current
cd /opt/askone/current

OFFLINE_EXPECTED_ARCH=amd64 \
scripts/load_offline_images.sh images/askone-offline-images-<previous-version>.tar.gz

docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  up -d
```

如果本次发布包含数据库迁移，回滚前必须确认迁移可逆；不可逆时先恢复数据库备份。

## 15. 常见问题

### no matching manifest for linux/amd64

说明构建或拉取时没有指定 amd64，重新在构建机执行：

```bash
export DOCKER_PLATFORM=linux/amd64
scripts/prepare_amd64_offline_release.sh
```

### exec format error

几乎一定是把 arm64 镜像加载到了 x86 机器。用加载脚本的架构校验能提前拦住：

```bash
OFFLINE_EXPECTED_ARCH=amd64 scripts/load_offline_images.sh images/<archive>.tar.gz
```

### 生产现场尝试拉公网镜像

确认使用了 `docker-compose.offline.yaml`，并检查最终配置：

```bash
docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  config | grep pull_policy
```

### Postgres healthy 但 web 连不上数据库

检查这五个值是否一致：

```env
POSTGRES_USER
POSTGRES_PASSWORD
POSTGRES_DB
PG_URL
METADATA_DATABASE_URL
```

### LLM 调不通

在 `web`、`goose`、`ask` 容器内分别检查内网模型网关：

```bash
docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  exec web sh -lc 'wget -S -O- "$OPENAI_BASE_URL/models"'
```

如果公司网关不支持 `/models`，改用网关提供的健康检查地址。
