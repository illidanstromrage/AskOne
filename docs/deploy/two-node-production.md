# 双机生产部署方案

本文档用于无公网生产环境。目标是把重计算链路放到一台机器，把 Web、数据库和平台服务放到另一台机器。

## 1. 结论

这个方案合理，适合作为第一版生产部署：

- 机器 A：平台节点，运行 `web`、`postgres`、`qdrant`、`core-api`、`metadata-service`、普通 Ask Lite 常驻 `ask` 服务、`askone-mcp-server`。
- 机器 B：运行时节点，运行 `goose`、`goose-manager`，并由 `goose-manager` 在本机创建项目级 Goose runtime 容器。

这样拆分后，普通 Ask 作为轻量常驻服务留在平台节点，附件分析、Python、PPT、Goose 长任务仍放在运行时节点，不会挤占 Web 和数据库资源。Docling/OCR 视觉解析链路当前停用，仅保留预留实现，不纳入生产部署。

## 2. 必须满足的条件

两台机器之间必须互通这些端口：

```text
平台节点 -> 运行时节点: 3100, 3200
运行时节点 -> 平台节点: 3000
平台节点本机: 3110
用户浏览器 -> 平台节点: 443 或 3000
```

生产只应对用户暴露 HTTPS 入口。`3100`、`3200` 只允许平台节点访问；`3110` 是平台节点本机普通 Ask Lite 健康检查/服务端口，不对用户暴露。

`INTERNAL_MCP_TOKEN` 必须在两台机器一致。`WREN_METADATA_SERVICE_TOKEN` 只在平台节点内部使用。

两节点部署时，平台节点 Web 不能直接访问 `askdata-goose-project-*` 这类运行时容器名；这些名字只在运行时节点 Docker 网络内可解析。平台节点应设置 `GOOSE_RUNTIME_ACCESS_MODE=manager-proxy`，让 Web 通过 `GOOSE_MANAGER_ENDPOINT` 访问项目 runtime。

如果后续扩展为多台运行时机器，每台机器都运行一个 `goose-manager`，并在各自 runtime-node env 中配置唯一的 `GOOSE_MANAGER_NODE_KEY` / `GOOSE_MANAGER_NODE_LABEL`。平台节点继续保留 `GOOSE_MANAGER_ENDPOINT` 作为单节点兼容兜底，同时配置：

```env
GOOSE_MANAGER_ENDPOINTS=default=http://<runtime-node-ip>:3200;gpu-a=http://<gpu-runtime-node-ip>:3200
```

项目级落点在配置中心的“项目运行绑定”里选择对应 nodeKey。未指定项目仍走默认节点；指定节点不可用时会回退默认节点，并在容器 label 与日志中心里标记 fallback。

## 3. 存储设计

推荐给两台机器挂同一个共享目录，例如：

```text
/data/askone/artifacts
```

并把 Compose 的 `askone-artifacts` volume 映射到这个目录。没有共享存储时，也可以先依赖 Goose 向 Web 注册产物，但 Word、PPT、图片、附件下载路径会更容易出现跨机器找不到文件的问题。正式生产建议使用 NFS、NAS、MinIO 或企业对象存储。

数据库和 Qdrant 在平台节点持久化，并纳入备份。

## 4. 镜像准备

联网构建机使用固定版本 tag，不要用 `latest`：

```bash
export VERSION=2026.06.09-001-amd64

export CORE_API_IMAGE=wren-askdata-core-api:${VERSION}
export METADATA_SERVICE_IMAGE=wren-askdata-metadata-service:${VERSION}
export ASKONE_MCP_SERVER_IMAGE=wren-askdata-askone-mcp-server:${VERSION}
export WEB_IMAGE=wren-askdata-web:${VERSION}
export GOOSE_RUNTIME_IMAGE=wren-askdata-goose:${VERSION}
export GOOSE_MANAGER_IMAGE=wren-askdata-goose-manager:${VERSION}

docker compose -f deploy/docker/docker-compose.yaml build \
  core-api metadata-service askone-mcp-server web \
  goose goose-manager
```

打全量离线包：

```bash
export OFFLINE_ARCHIVE_NAME=askone-offline-images-${VERSION}.tar.gz
scripts/package_offline_images.sh
```

也可以分机器打包：

```bash
OFFLINE_IMAGE_GROUP=platform \
OFFLINE_ARCHIVE_NAME=askone-platform-images-${VERSION}.tar.gz \
scripts/package_offline_images.sh

OFFLINE_IMAGE_GROUP=runtime \
OFFLINE_ARCHIVE_NAME=askone-runtime-images-${VERSION}.tar.gz \
scripts/package_offline_images.sh
```

## 5. 平台节点启动

拷贝这些文件到平台节点：

```text
deploy/docker/docker-compose.yaml
deploy/docker/docker-compose.offline.yaml
deploy/docker/docker-compose.platform-node.yaml
deploy/docker/.env.production.platform-node.example
scripts/load_offline_images.sh
```

把 `.env.production.platform-node.example` 复制成 `.env.production`，修改密码、token、运行时节点 IP 和模型网关。

加载镜像：

```bash
scripts/load_offline_images.sh images/askone-platform-images-<version>.tar.gz
```

启动平台服务：

```bash
docker compose --env-file .env.production \
  -f docker-compose.yaml \
  -f docker-compose.offline.yaml \
  -f docker-compose.platform-node.yaml \
  up -d postgres qdrant metadata-service core-api ask askone-mcp-server web
```

## 6. 运行时节点启动

拷贝这些文件到运行时节点：

```text
deploy/docker/docker-compose.yaml
deploy/docker/docker-compose.offline.yaml
deploy/docker/docker-compose.runtime-node.yaml
deploy/docker/.env.production.runtime-node.example
scripts/load_offline_images.sh
```

把 `.env.production.runtime-node.example` 复制成 `.env.production`，修改 token、平台节点 IP 和模型网关。

加载镜像：

```bash
scripts/load_offline_images.sh images/askone-runtime-images-<version>.tar.gz
```

启动运行时服务：

```bash
docker compose --env-file .env.production \
  -f docker-compose.yaml \
  -f docker-compose.offline.yaml \
  -f docker-compose.runtime-node.yaml \
  up -d goose goose-manager
```

## 7. 验收顺序

先在运行时节点检查：

```bash
curl -fsS http://127.0.0.1:3100/health
curl -fsS http://127.0.0.1:3200/health
```

再在平台节点检查：

```bash
curl -fsS http://<runtime-node-ip>:3200/health
curl -fsS http://127.0.0.1:3110/health
curl -fsS http://127.0.0.1:3000/api/auth/me
```

最后做业务验收：

- 登录，创建或切换项目。
- 普通 Ask 快速问数执行一个简单 SQL，确认没有创建 Ask+ 动态 runtime。
- Ask+ 问“我有哪些数据可以用？”。
- 上传 PDF 或 Excel，选择“附件分析”，确认 Goose runtime 能获取附件并基于可用 Python/PDF 工具分析。Docling“视觉解析”入口当前置灰预留，不作为验收项。
- 生成 Word 或图表，确认产物可下载。
- 开两个用户并发发起 Ask+，确认不会互相堵塞。
- 在容器管理页确认运行中、排队、失败、回收状态正常。

## 8. 资源建议

平台节点：

```text
CPU: 8 core 起
内存: 16 GB 起
磁盘: 200 GB 起，数据库和 artifact 单独规划
```

运行时节点：

```text
CPU: 12 core 起
内存: 32 GB 起
磁盘: 300 GB 起，Goose workspace 和产物目录单独规划
```

如果 PDF、扫描件或图片分析较多，运行时节点优先加内存，其次加 CPU；优先补齐 Goose 镜像中的 PDF/OCR 可选依赖，而不是启用 Docling 容器。

## 9. 常见问题

如果 Web 显示附件一直解析中，先检查平台节点能否访问 `http://<runtime-node-ip>:3400/health`，再检查两台机器的 `INTERNAL_MCP_TOKEN` 是否一致。

如果 Ask+ 一直排队，先看 `goose-manager` 日志和 Docker runtime 容器数量，再检查 `GOOSE_RUNTIME_PIDS_LIMIT`、CPU、内存和 Docker socket 权限。

如果页面提问后报 `getaddrinfo ENOTFOUND askdata-goose-project-*`，说明平台节点 Web 正在直连运行时容器 DNS。确认平台节点使用了包含 runtime manager proxy 的 Web 镜像，运行时节点使用了对应的 `goose-manager` 镜像，并设置 `GOOSE_RUNTIME_ACCESS_MODE=manager-proxy`。

如果产物无法下载，优先检查 artifact 共享存储，其次检查 `ASKONE_WEB_ARTIFACT_ENDPOINT` 是否指向平台节点 Web。
