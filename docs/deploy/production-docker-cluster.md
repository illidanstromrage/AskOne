# 生产 Docker 集群部署方案

本文档面向无公网生产环境。目标是在 Docker 集群中稳定运行 AskOne，支持快速问数、深度分析、Goose 项目容器、MCP 工具、文件产物和审计。

## 1. 推荐架构

```text
用户浏览器
  -> HTTPS / Nginx / Ingress
    -> web
      -> postgres
      -> core-api
      -> metadata-service
      -> goose-manager
      -> askone-mcp-server
    -> goose project runtime containers
    -> qdrant
    -> shared artifact storage
```

生产环境应把状态数据和计算容器分开：

- `web`、`core-api`、`metadata-service`、`askone-mcp-server` 可横向扩展，但要先确认会话、artifact 和配置存储共享。
- `postgres` 和 `qdrant` 是有状态服务，优先使用公司已有数据库/向量库服务；如果用容器跑，必须有持久化和备份。
- `goose-manager` 需要管理运行时容器。Docker Compose 单机可以挂载 Docker socket；集群部署要明确调度模型。

## 2. Docker Compose、Swarm、Kubernetes 的选择

### 单机 Docker Compose

适合试点和单节点生产：

- 部署简单。
- 当前 `deploy/docker/docker-compose.yaml` 可直接使用。
- Goose Manager 通过 Docker socket 创建项目容器。

风险：

- 单机故障会影响全系统。
- artifact 使用本地 volume 时无法天然多节点共享。

### Docker Swarm

适合公司已有 Swarm 运维能力时使用：

- 可使用私有 registry 分发镜像。
- 服务副本和 overlay 网络较容易管理。

需要额外设计：

- Goose Manager 如何在 Swarm 中创建/约束 runtime 容器。
- artifact 共享存储。
- 只允许 Goose Manager 访问受控 Docker API。

### Kubernetes

适合正式大规模生产：

- Goose Runtime 应改造成 Job/Pod 管理。
- Secret、ConfigMap、PVC、Ingress、HPA 更完善。

需要改造：

- Goose Manager 从 Docker socket 管理改成 Kubernetes API 管理。
- runtime lease、工作目录、artifact 输出目录改成 PVC/对象存储。

当前最快上线建议：先用单机或小集群 Docker Compose/Swarm 跑生产试点；等并发和隔离验证稳定后，再迁移 Kubernetes。

## 3. 镜像发布策略

生产镜像必须使用固定 tag：

```text
wren-askdata-web:2026.06.02-001
wren-askdata-goose:2026.06.02-001
wren-askdata-askone-mcp-server:2026.06.02-001
```

发布记录必须包含：

- Git commit SHA
- 镜像 tag
- 镜像 sha256
- Compose 文件版本
- `.env.production` 版本
- 数据库迁移版本
- smoke 测试结果

离线生产环境参考：

- `docs/deploy/offline-production-package.md`
- `docs/deploy/production-amd64-offline.md`
- `docs/deploy/two-node-amd64-offline.md`

## 4. 生产配置要求

关键配置：

```env
AUTH_COOKIE_SECURE=true
TELEMETRY_ENABLED=false
WREN_METADATA_SERVICE_TOKEN=<strong-random-token>
INTERNAL_MCP_TOKEN=<strong-random-token>
BOOTSTRAP_ADMIN_PASSWORD=<strong-initial-password>
GOOSE_MAX_CONTAINERS_PER_USER=0
GOOSE_WARM_POOL_ENABLED=true
ASK_PLUS_EXECUTION_IN_GOOSE=true
ASK_PLUS_ACP_LONG_ANALYSIS_TIMEOUT_MS=600000
ASK_PLUS_ACP_PPT_MASTER_TIMEOUT_MS=900000
```

`GOOSE_MAX_CONTAINERS_PER_USER=0` 表示不按用户限制数量。生产是否开放无限制要结合容器资源配额决定。建议实际生产用项目级容器复用 + 队列/lease，并在 Docker 层限制 CPU、内存和进程数。

## 5. 存储要求

必须持久化：

```text
postgres-data
qdrant-data
goose-native-data
goose-native-config
askone-artifacts
```

artifact 是用户下载 PPT、Word、Excel、图表和附件的关键路径。多节点时必须是共享存储或对象存储。

推荐目标形态：

```text
Goose 容器生成文件
  -> askone-mcp-server/web artifact register
  -> 共享存储或对象存储
  -> web /api/artifacts/{id}
  -> 用户下载
```

## 6. 网络和安全

- 只暴露 Web HTTPS 入口。
- Postgres、Qdrant、Core API、Metadata Service、MCP、Goose、Goose Manager 不直接暴露公网。
- 内部服务通过 Docker network 或集群 service name 访问。
- Docker socket 访问是高权限能力，生产必须限制 Goose Manager 所在节点和权限。
- 非 SELECT SQL 必须继续由平台 MCP/Core policy 拦截。
- 所有内部 token 至少 32 位随机字符串。

## 7. 资源建议

单个 Goose 项目容器建议：

```text
内存：4 GB 起
CPU：1-2 core 起
进程数：128
空闲回收：30 分钟
长任务超时：10-15 分钟
```

基础服务试点规格：

```text
web: 1-2 CPU / 2 GB
core-api: 2 CPU / 4 GB
metadata-service: 1 CPU / 1 GB
askone-mcp-server: 1-2 CPU / 2 GB
goose-manager: 1 CPU / 1 GB
postgres: 2 CPU / 4-8 GB
qdrant: 2 CPU / 4-8 GB
```

实际规格取决于用户数、数据量、LLM 响应时间、PPT/Word/机器学习任务并发。

## 8. 上线步骤

1. 在联网构建机打镜像并生成离线镜像包。
2. 将离线包、Compose、生产 `.env`、证书、脚本传到生产服务器。
3. 校验所有文件 sha256。
4. `docker load` 镜像。
5. 启动 Postgres、Qdrant、核心服务和 Web。
6. 执行健康检查。
7. 登录并修改初始化管理员密码。
8. 配置项目大模型、数据源、权限和 MCP。
9. 跑业务 smoke。
10. 记录发布版本和回滚方式。

## 9. 回滚

回滚必须提前准备上一版本镜像包和 `.env`：

```bash
docker compose --env-file compose/.env.production \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  down

scripts/load_offline_images.sh images/askone-offline-images-<previous>.tar.gz

docker compose --env-file compose/.env.production.previous \
  -f compose/docker-compose.yaml \
  -f compose/docker-compose.offline.yaml \
  up -d
```

如果本次发布包含数据库迁移，回滚前必须确认迁移是否可逆。不可逆迁移要先做数据库备份。

## 10. 生产验收清单

- [ ] 所有镜像使用固定 tag。
- [ ] 生产 `.env` 未入 Git。
- [ ] 所有内部 token 已更换。
- [ ] HTTPS 已启用。
- [ ] 只有 Web 暴露给用户网络。
- [ ] Postgres 和 artifact 已配置备份。
- [ ] 快速问数可执行只读查询。
- [ ] 深度分析可调用 Goose 和 MCP。
- [ ] PPT/Word/Excel/图表产物可下载。
- [ ] 附件上传失败时有明确错误，不会一直卡住。
- [ ] 容器回收正常。
- [ ] 执行审计可查询。
- [ ] 具备上一版本回滚包。
