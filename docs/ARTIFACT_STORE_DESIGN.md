# Artifact Store Design

## 1. 目标

Artifact Store 负责管理分析助手、工具调用、报表生成、PPT/Excel/Word/图片等产物。容器只负责生成文件，不负责长期保存和权限控制。

```text
Runtime:
  产生文件

Artifact Store:
  保存文件内容
  登记元数据
  控制下载权限
  支持清理和迁移

Execution:
  记录本次执行产出了哪些 artifact
```

## 2. 第一版边界

第一版采用 local-fs backend：

```text
storage_backend:
  local-fs

默认根目录:
  apps/web/.tmp/artifacts

可通过环境变量覆盖:
  ASKDATA_ARTIFACT_DIR
```

第一版登记两类 artifact：

```text
Ask+ 用户上传附件
Ask+ 工具调用返回的 result.data.artifacts
```

工具输出中的 `contentBase64` 暂时保留，用于前端预览兼容；下载优先走 `/api/artifacts/{id}`。

用户上传附件不再长期保存在 `ask_plus_message.artifacts.attachments.contentBase64` 中。消息只保存 `artifactId`、`downloadUrl`、文件名、MIME 和大小；构建 runtime payload 时再从 Artifact Store 读取文件并注入当前执行。

## 3. 表结构

```text
artifact:
  id
  project_id
  user_id
  user_email
  session_id
  execution_id
  message_id
  kind
  filename
  mime_type
  size
  storage_backend
  storage_key
  visibility
  status
  metadata
  expires_at
  created_at
  updated_at
```

关键原则：

```text
project_id 是项目权限边界。
visibility + user_id/user_email 是人员权限边界。
session_id / execution_id / message_id 是追溯边界。
storage_key 不能直接暴露给用户。
下载必须走 Web API 鉴权。
```

## 4. 本地目录规范

```text
projects/{projectId}/
  users/{userIdOrEmail}/
    sessions/{sessionId}/
      executions/{executionId}/
        {kind}/
          {artifactId}-{filename}
```

对象存储迁移时，`storage_key` 可保持同一逻辑结构。

## 5. 下载鉴权

下载入口：

```text
GET /api/artifacts/{artifactId}
```

流程：

```text
1. 校验登录态。
2. 读取 artifact 元数据。
3. 校验用户是否可访问 artifact.project_id。
4. 如果 visibility 是 user/private/session，再校验 artifact owner 或 admin。
5. 从 storage backend 读取文件。
6. 设置 Content-Type 和 Content-Disposition。
```

不允许：

```text
直接暴露宿主机路径。
直接暴露容器路径。
绕过项目权限下载。
同项目成员绕过 user/private/session visibility 下载。
```

## 6. 后续演进

```text
Node A1:
  已完成 artifact 表、local-fs store、下载 API、Ask+ tool artifact 登记。

Node A2:
  用户上传附件也进入 artifact store，不再长期保存在 message JSON。
  已完成。

Node A3:
  execution.output_artifacts 存 artifact IDs 和摘要。
  已完成第一版。

Node A4:
  配置中心增加 artifact 存储状态、容量和清理策略。
  已完成第一版：项目总览展示工具调用数和 artifact 数。

Node A5:
  增加 S3-compatible backend。

Node A6:
  增加过期清理、孤儿文件清理和项目删除异步清理。
```
