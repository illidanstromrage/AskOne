# Wren Core API

`core-api` 是问数平台新增的 Engine 适配服务。它把 `packages/wren-core/core/wren` 中的 `WrenEngine` Python SDK 暴露为 HTTP API，并保留一组 legacy `wren-ui` 需要的 `/v1/mdl/*` 兼容路径。

## 本地运行

```bash
cd apps/core-api
pip install -e ../../packages/wren-core/wren-core-py
pip install -e ../../packages/wren-core/wren
pip install -e .
uvicorn wren_core_api.main:app --host 0.0.0.0 --port 8000
```

## 主要接口

- `GET /health`
- `GET /version`
- `POST /v1/query/dry-plan`
- `POST /v1/query/dry-run`
- `POST /v1/query/preview`
- `POST /v1/query/execute`
- `POST /v1/query/raw`
- `GET|POST /v1/mdl/dry-plan`
- `GET|POST /v1/mdl/dry-run`
- `GET|POST /v1/mdl/preview`
- `POST /v1/mdl/validate/column_is_valid`

## 说明

当前版本优先解决 UI/AI Service 与最新 Wren Core 的解耦问题。连接池、权限策略、MDL 版本转换和 DuckDB legacy raw query 会在后续阶段完善。
