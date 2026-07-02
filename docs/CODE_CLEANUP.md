# 代码与文档清理记录

更新时间：2026-05-29

## Goose 源码目录

`goose-main` 已改名为 `goose`。

保留内容：

- `Cargo.toml` / `Cargo.lock`
- `.cargo/config.toml`
- `rust-toolchain.toml`
- `clippy.toml` / `deny.toml`
- `LICENSE`
- `crates/`
- `vendor/v8`

删除内容：

- 上游文档站：`goose/documentation`
- 上游前端与桌面 UI：`goose/ui`
- 示例、评测、bot、辅助服务：`goose/examples`、`goose/evals`、`goose/services/ask-ai-bot`、`goose/oidc-proxy`、`goose/recipe-scanner`、`goose/workflow_recipes`
- 上游 CI、devcontainer、Hermit、本地开发脚本和发布说明：`goose/.github`、`goose/.devcontainer`、`goose/bin`、`goose/scripts`、`goose/*.md` 中不参与 runtime 构建的上游说明文档

验证结果：

- `apps/goose-runtime/Dockerfile` 已改为 `COPY goose ./`
- `wren-askdata-goose:latest` 已用清理后的源码重建成功
- Compose 中 `wren-askdata-goose-1` 已切换到新镜像并健康
- `scripts/production-readiness-check.sh` 在跳过 Ask/权限 smoke 的情况下通过服务健康和 Runtime 生命周期检查

## 平台文档

删除的过期平台文档：

- `docs/ARCHITECTURE_REVIEW.md`
- `docs/EXECUTION_CHECKPOINTS.md`
- `docs/GOOSE_INTEGRATION_REVIEW_PLAN.md`
- `docs/INTELLIGENT_ASKING_DEVELOPMENT_PLAN.md`

新增：

- `docs/README.md`：当前有效文档索引
- `docs/CODE_CLEANUP.md`：本清理记录

## 生成物

已删除：

- `.DS_Store`
- Python `__pycache__`
- `*.pyc`
