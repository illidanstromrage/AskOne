# 代码上远程仓库操作说明

本文档用于把当前 AskOne 平台代码纳入公司远程仓库。当前目录尚未初始化 Git，首次入库前必须先清理本地运行产物和密钥。

## 1. 入库原则

- 只提交源代码、Dockerfile、Compose、脚本、文档和示例配置。
- 不提交真实 `.env`、API Key、数据库密码、TLS 私钥、运行日志、artifact、`node_modules`、`.next`、Docker 离线镜像包。
- 生产密钥通过公司密钥系统、运维环境变量或线下交付的加密配置管理。
- 开源来源和许可证需要单独归档，建议后续补充 `THIRD_PARTY_NOTICES.md`。

## 2. 首次初始化

在仓库根目录执行：

```bash
git init
git branch -M main
git status --short
```

确认 `git status --short` 中没有这些内容：

```text
deploy/docker/.env
node_modules
.next
dist/offline
*.tar.gz
*.key
*.pem
```

## 3. 首次提交

```bash
git add .
git status --short
git commit -m "Initial AskOne enterprise platform baseline"
```

如果 `git add .` 后发现误加入密钥或运行产物，先取消暂存：

```bash
git restore --staged <path>
```

再补充 `.gitignore` 后重新 `git add .`。

## 4. 绑定远程仓库

由管理员先在 GitHub/GitLab/Gitee 或公司内网 Git 创建空仓库，然后执行：

```bash
git remote add origin <repo-url>
git push -u origin main
```

后续日常提交：

```bash
git status --short
git add <changed-files>
git commit -m "<type>: <summary>"
git push
```

推荐提交类型：

```text
feat: 新功能
fix: 缺陷修复
chore: 构建、脚本、依赖、部署调整
docs: 文档
test: 测试
refactor: 不改变行为的重构
```

## 5. 入库前检查清单

- [ ] 根目录有 `.gitignore`，并已排除本地密钥和运行产物。
- [ ] `deploy/docker/.env` 未被暂存。
- [ ] `apps/web/node_modules` 和 `apps/askone-mcp-server/node_modules` 未被暂存。
- [ ] `apps/web/.next` 未被暂存。
- [ ] `dist/offline` 离线包未被暂存。
- [ ] 所有真实 API Key、LLM Key、数据库密码、TLS 私钥均未入库。
- [ ] 本地完成 `apps/web` 类型检查和核心单测。
- [ ] 本地 Docker Compose 可启动。

## 6. 建议的分支策略

生产前建议使用三条主线：

```text
main        生产稳定版本
release/*   发布候选版本
dev         日常开发版本
```

上线流程建议：

```text
dev -> release/2026.06.x -> main
```

每次发布都要记录：

- 镜像 tag
- Git commit SHA
- 数据库迁移版本
- `.env.production` 版本
- 离线镜像包校验和
- smoke 测试结果
