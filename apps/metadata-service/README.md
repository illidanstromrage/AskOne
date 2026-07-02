# Wren Metadata Service

独立 metadata-service，负责提供平台级项目上下文。

设置 `METADATA_DATABASE_URL` 时使用 PostgreSQL 持久化；未设置时回退内存存储，便于本地开发。

## API

- `GET /health`
- `GET /version`
- `PUT /v1/projects/{project_id}/context`
- `GET /v1/projects/{project_id}/context`
- `DELETE /v1/projects/{project_id}/context`
- `PUT /v1/config/{namespace}/{key}`
- `GET /v1/config/{namespace}/{key}`
- `GET /v1/config/{namespace}`

## 说明

默认不要求写入 `connectionInfo`，避免第一阶段扩散数据源密钥。后续可接入 KMS/Secret Manager，并只对 `core-api` 暴露解密后的运行时连接信息。

## PostgreSQL

```bash
export METADATA_DATABASE_URL=postgresql://wren:wren@localhost:5432/wren
```

服务启动时会自动创建 `project_context` 和 `platform_config` 表。
