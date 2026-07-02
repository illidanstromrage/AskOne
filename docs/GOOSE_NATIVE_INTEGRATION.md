# AskOne Goose Native Integration

## Current State

AskOne is moving directly to native Goose. The previous self-written Ask+
execution gateway has been removed from the runtime path.

What exists now:

- `apps/goose-runtime` builds a native `goose serve` runtime image.
- `apps/goose-runtime/skills` contains the AskOne Goose skills.
- `apps/askone-mcp-server` exposes AskOne MCP tools to Goose.
- Ask+ persists product history in `ask_plus_session` and
  `ask_plus_message`.
- Ask+ calls Goose through ACP: `session/new`, `session/load`,
  `session/prompt`.

What remains to harden:

- persistent native Goose session/log/config storage layout
- Goose session diagnostics and export
- MCP/tool governance and audit completeness
- prompt/skill registry and eval

## Target

AskOne should use Goose as the actual agent runtime. Based on the local Goose
source in `goose`, the preferred integration path is ACP HTTP, not a
hand-written model loop and not an interactive CLI wrapper.

The target path is:

```text
AskOne Web
  -> Ask+ Runtime Manager
  -> Native Goose Runtime Container running `goose serve`
  -> Goose ACP connection
  -> Goose session/new | session/load | session/prompt
  -> AskOne MCP Extension
  -> AskOne metadata/query/artifact tools
```

AskOne remains responsible for:

- user authentication
- project isolation
- execution records
- artifact storage
- configuration center
- governance and audit

Goose becomes responsible for:

- session context
- session resume
- extension orchestration
- model/tool loop
- context compaction
- local session logs
- session export and diagnostics

## Goose Source Findings

The copied Goose source is under:

```text
goose/
```

Important code paths:

- Upstream ACP test client was reviewed before cleanup and demonstrated the
  native ACP protocol: `initialize`, `session/new`, `session/load`,
  `session/prompt`.
- `goose/crates/goose-cli/src/cli.rs`
  Implements `goose serve`, `goose acp`, `goose run`, `goose session`.
- `goose/crates/goose/src/acp/transport/mod.rs`
  Exposes HTTP routes:
  `/health`, `/status`, `/acp`.
- Upstream UI SDK source was reviewed before cleanup.
  It showed the correct Streamable HTTP client behavior:
  initialize first, keep `Acp-Connection-Id`, pass `Acp-Session-Id` for session
  scoped methods, consume SSE streams.
- `goose/crates/goose/src/session/session_manager.rs`
  Uses `sessions.db`; `SessionManager::new(data_dir)` controls the data root.
- Upstream session documentation was reviewed before cleanup and confirmed
  auto-compaction and context strategies are native Goose features.

Therefore AskOne should integrate Goose through ACP:

```text
POST /acp initialize
POST /acp session/new
POST /acp session/load
POST /acp session/prompt
GET  /acp SSE stream
```

The self-written Ask+ execution gateway is not part of the target architecture
and should not be reintroduced as a fallback path.

## Decision Record: Ask+ Owns History, Goose Owns Runtime Context

Confirmed on 2026-05-27:

- Ask+ keeps the product history and enterprise records.
- Goose runs as the native agent runtime.
- `goose-manager` manages containers only; it must not synthesize or own Goose
  session ids.
- `ask_plus_session.goose_session_id` is empty until Goose ACP returns a real
  session id.
- A Goose session id must come from `session/new` or successful `session/load`.
- Opening a historical Ask+ session reads Ask+ DB first. Goose is started only
  when the user continues the conversation or runs an analysis task.

The relationship is:

```text
project + user
  -> runtimeKey
  -> one reusable Goose runtime container

ask_plus_session.id
  -> one Ask+ product conversation
  -> one native Goose session id in ask_plus_session.goose_session_id
```

Resume flow:

```text
Open Ask+ historical session
  -> read ask_plus_session + ask_plus_message for UI history
  -> user sends a follow-up
  -> start/reuse Goose runtime by user + project runtimeKey
  -> if ask_plus_session.goose_session_id exists:
       ACP session/load
     else:
       ACP session/new, then persist returned sessionId
  -> ACP session/prompt
  -> write assistant message, execution, artifacts, tool logs back to Ask+
```

## Session Mapping

AskOne and Goose need a strict mapping:

```text
ask_plus_session.id      -> AskOne conversation id
ask_plus_session.project -> project boundary
ask_plus_session.user    -> user boundary
goose_session_id         -> native Goose session id returned by ACP
runtime_key              -> user + project runtime container
```

Rules:

- One AskOne conversation maps to one Goose session.
- One user + project may reuse one runtime container.
- Multiple AskOne conversations in the same runtime must still use separate
  Goose sessions.
- Project switching may recycle the runtime container, but must not delete the
  native Goose session data.
- Do not generate synthetic ids such as `goose_{askPlusSessionId}`.

## Storage

Native Goose session storage must be mounted into the runtime container:

```text
/data/askone/goose/
  projects/{projectId}/
    users/{userId}/
      sessions/
        sessions.db
      logs/
      config/
```

Do not store native Goose session data only inside the container filesystem.
Container recycle must not erase conversation memory.

## MCP / Extension Strategy

The current `/api/internal/mcp/tools/call` endpoint is a tool-call facade. It is
not enough for native Goose.

We need an AskOne MCP extension that exposes:

- `askdata.metadata`
- `askdata.query`
- `askdata.business_terms`
- `askdata.sql_examples`
- `askdata.python`
- later: report, spreadsheet, ppt, image, dashboard tools

Preferred implementation:

```text
apps/askone-mcp-server/
  src/server.ts
```

It should support Streamable HTTP first, because Goose can start sessions with
HTTP extensions. Stdio can be added later for local debugging.

Security rules:

- every tool call carries project id, user id, session id, execution id
- SQL tool remains read-only
- system schemas remain blocked
- tool logs continue to be written to `tool_execution_log`
- file-producing tools register outputs through
  `/api/internal/artifacts/register` and return artifact references; base64
  payloads are only a fallback when direct registration fails

## Runtime Startup

The runtime manager should start or reuse a container with runtime/project/user
context only:

```text
ASKDATA_RUNTIME_KEY={userId/projectId runtime key}
ASKDATA_PROJECT_ID={projectId}
ASKDATA_USER_ID={userId}
ASKONE_MCP_SERVER_URL=http://askone-mcp-server:3300/mcp
```

The runtime manager does not set `GOOSE_SESSION_ID`. The Web execution adapter
invokes native Goose ACP and stores the returned session id on
`ask_plus_session.goose_session_id`.

Preferred runtime command:

```bash
goose serve \
  --host 0.0.0.0 \
  --port 3100 \
  --with-builtin developer
```

The exact builtins and extension policy must be controlled by AskOne project
configuration. AskOne MCP should be attached through Goose extension config or
session `mcpServers`, not by manually passing OpenAI tool schemas.

CLI commands are still useful for diagnostics and tests when a real Goose
session id is available:

```bash
goose run --resume --session-id "$GOOSE_NATIVE_SESSION_ID" --text "..."
goose session export --format json --session-id "$GOOSE_NATIVE_SESSION_ID"
```

They should not be the primary backend request path.

## Offline Deployment

The target deployment environment is assumed to have no Internet access. Goose
runtime delivery must therefore be artifact-based, not dependency-download
based.

Default deployment rule:

- build all AskOne images in a connected CI/build environment
- package them with `scripts/package_offline_images.sh`
- transfer the image archive and deployment files to the intranet server
- load images with `scripts/load_offline_images.sh`
- start Docker Compose with `deploy/docker/docker-compose.offline.yaml`

The offline Compose override disables local builds and sets
`pull_policy: never` for build-backed services. If an image is missing, startup
should fail immediately instead of trying to pull from the Internet.

Recommended intranet startup:

```bash
docker compose \
  -f deploy/docker/docker-compose.yaml \
  -f deploy/docker/docker-compose.offline.yaml \
  up -d
```

Source-level Goose rebuilds are not the normal deployment path. If a rebuild is
unavoidable, prepare Cargo dependencies in a connected environment with
`scripts/prepare_goose_cargo_vendor.sh`, preload the Rust/base Docker images,
extract the vendor directory into `goose/vendor`, and build with
`GOOSE_CARGO_BUILD_OFFLINE=true`.

Goose runtime image policy:

- Rust builder image uses the same Rust channel as `goose/rust-toolchain.toml`.
- Runtime image excludes `git`, `python3-pip`, and `python3-venv` by default.
- Optional runtime packages are enabled only through explicit build args.
- Skills are copied into the runtime image with ownership set during `COPY`.
- `.dockerignore` keeps documentation, local build output, and generated
  offline bundles out of the Docker build context.

## Migration Plan

### Phase 1: Truthful Runtime Detection

- Add runtime health fields:
  - `nativeGooseInstalled`
  - `gooseVersion`
  - `sessionStoragePath`
  - `nativeModeEnabled`
- Configuration center must show native Goose runtime health.
- The native Ask+ execution path must call Goose ACP directly.

### Phase 2: Install Native Goose Runtime

- Build a runtime image that contains the Goose CLI/API.
- Mount persistent Goose config/session/log directories.
- Start native Goose with `goose serve`.
- Expose ACP HTTP on port `3100`.
- Move skills into the native Goose runtime image or mounted skill directory.

### Phase 3: AskOne MCP Extension

- Implement a real MCP server for AskOne tools.
- Register it with Goose per session.
- Remove the need to manually pass tool schemas into every model request.

### Phase 4: Native Session Execution

- Replace the gateway model loop with an ACP client.
- Use `session/new` for new AskOne conversations.
- Use `session/load` for existing AskOne conversations.
- Use `session/prompt` for follow-up messages.
- Use Goose resume for every follow-up message.
- Let Goose store conversation turns and tool results in its session database.
- Keep AskOne execution/artifact/tool-log records as enterprise audit data.

### Phase 5: Session Governance

- Add session export from Goose into AskOne.
- Add session diagnostics in configuration center.
- Add compaction visibility.
- Add retention policy.
- Add per-project MCP/skill/extension binding.

## Removed Legacy Gateway

The previous self-written execution gateway is not part of the target Ask+
architecture. Do not add new code paths that call a hand-written model/tool loop
for Ask+ execution.

## Non-Negotiables

- Do not rely on model memory.
- Do not rely on container memory for conversation state.
- Do not pass all tools to the model up front.
- Do not invent tables or fields from prior chat history.
- Do not delete native Goose session data when recycling a container.
- Do not reintroduce a self-written Goose substitute.
