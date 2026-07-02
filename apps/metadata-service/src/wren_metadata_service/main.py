from __future__ import annotations

import os
import secrets

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.responses import ORJSONResponse

from wren_metadata_service import __version__
from wren_metadata_service.models import (
    AuditEventCreate,
    BootstrapInit,
    PlatformConfigUpsert,
    ProjectContextUpsert,
)
from wren_metadata_service.store import create_project_context_store

app = FastAPI(
    title="Wren Metadata Service",
    version=__version__,
    default_response_class=ORJSONResponse,
)

store = create_project_context_store()


def require_internal_token(
    authorization: str | None = Header(default=None),
    x_internal_token: str | None = Header(default=None),
) -> None:
    expected = os.getenv("WREN_METADATA_SERVICE_TOKEN")
    if not expected:
        return

    token = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
    elif x_internal_token:
        token = x_internal_token

    if not token or not secrets.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/version")
async def version():
    return {"metadataServiceVersion": __version__}


@app.get("/v1/bootstrap/status")
async def bootstrap_status(
    _: None = Depends(require_internal_token),
):
    config = store.get_config("platform", "bootstrap")
    value = config.value if config else {}
    return {
        "initialized": bool(value.get("initialized")),
        "defaultWorkspaceId": value.get("defaultWorkspaceId"),
        "defaultLocale": value.get("defaultLocale", "zh-CN"),
        "completedSteps": value.get("completedSteps", []),
    }


@app.post("/v1/bootstrap")
async def bootstrap(
    payload: BootstrapInit,
    _: None = Depends(require_internal_token),
):
    existing = store.get_config("platform", "bootstrap")
    if existing and existing.value.get("initialized"):
        raise HTTPException(status_code=409, detail="Platform already initialized")

    workspace = store.upsert_config(
        PlatformConfigUpsert(
            namespace="workspace",
            key=payload.workspace_id,
            value={
                "id": payload.workspace_id,
                "name": payload.workspace_name,
                "status": "active",
            },
        )
    )
    user = store.upsert_config(
        PlatformConfigUpsert(
            namespace="user",
            key=payload.admin_email,
            value={
                "id": payload.admin_email,
                "email": payload.admin_email,
                "displayName": payload.admin_display_name,
                "status": "active",
                "roles": ["admin"],
                "workspaceIds": [payload.workspace_id],
            },
        )
    )
    platform = store.upsert_config(
        PlatformConfigUpsert(
            namespace="platform",
            key="bootstrap",
            value={
                "initialized": True,
                "defaultWorkspaceId": payload.workspace_id,
                "defaultLocale": payload.default_locale,
                "completedSteps": ["workspace", "admin"],
                "updatedBy": payload.admin_email,
            },
        )
    )
    store.upsert_config(
        PlatformConfigUpsert(
            namespace="ui",
            key="default",
            value={
                "locale": payload.default_locale,
                "theme": "light",
                "density": "compact",
                "landingPage": "/home",
                "showSqlByDefault": False,
            },
        )
    )
    store.create_audit_event(
        AuditEventCreate(
            eventType="platform_config",
            actorId=payload.admin_email,
            workspaceId=payload.workspace_id,
            status="success",
            action="bootstrap",
            resourceType="platform",
            resourceId="bootstrap",
            metadata={"completedSteps": platform.value["completedSteps"]},
        )
    )
    return {"platform": platform, "workspace": workspace, "admin": user}


@app.get("/v1/datasources")
async def list_datasources(
    _: None = Depends(require_internal_token),
):
    return {"items": store.list_configs("datasource")}


@app.get("/v1/llms")
async def list_llms(
    _: None = Depends(require_internal_token),
):
    return {"items": store.list_configs("llm")}


@app.put("/v1/projects/{project_id}/context")
async def upsert_project_context(
    project_id: str,
    payload: ProjectContextUpsert,
    _: None = Depends(require_internal_token),
):
    if payload.project_id != project_id:
        raise HTTPException(status_code=400, detail="projectId does not match path")
    return store.upsert(payload)


@app.get("/v1/projects/{project_id}/context")
async def get_project_context(
    project_id: str,
    _: None = Depends(require_internal_token),
):
    context = store.get(project_id)
    if not context:
        raise HTTPException(status_code=404, detail="Project context not found")
    return context


@app.delete("/v1/projects/{project_id}/context")
async def delete_project_context(
    project_id: str,
    _: None = Depends(require_internal_token),
):
    deleted = store.delete(project_id)
    return {"deleted": deleted}


@app.put("/v1/config/{namespace}/{key}")
async def upsert_platform_config(
    namespace: str,
    key: str,
    payload: PlatformConfigUpsert,
    _: None = Depends(require_internal_token),
):
    if payload.namespace != namespace or payload.key != key:
        raise HTTPException(status_code=400, detail="namespace/key does not match path")
    return store.upsert_config(payload)


@app.get("/v1/config/{namespace}/{key}")
async def get_platform_config(
    namespace: str,
    key: str,
    _: None = Depends(require_internal_token),
):
    config = store.get_config(namespace, key)
    if not config:
        raise HTTPException(status_code=404, detail="Config not found")
    return config


@app.delete("/v1/config/{namespace}/{key}")
async def delete_platform_config(
    namespace: str,
    key: str,
    _: None = Depends(require_internal_token),
):
    return {"deleted": store.delete_config(namespace, key)}


@app.get("/v1/config/{namespace}")
async def list_platform_configs(
    namespace: str,
    _: None = Depends(require_internal_token),
):
    return {"items": store.list_configs(namespace)}


@app.post("/v1/audit/events")
async def create_audit_event(
    payload: AuditEventCreate,
    _: None = Depends(require_internal_token),
):
    return store.create_audit_event(payload)


@app.get("/v1/audit/events")
async def list_audit_events(
    project_id: str | None = None,
    event_type: str | None = None,
    limit: int = 100,
    _: None = Depends(require_internal_token),
):
    return {
        "items": store.list_audit_events(
            project_id=project_id,
            event_type=event_type,
            limit=limit,
        )
    }
