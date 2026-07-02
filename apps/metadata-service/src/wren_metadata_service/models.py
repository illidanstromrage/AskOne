from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class ProjectContextUpsert(BaseModel):
    project_id: str = Field(alias="projectId")
    manifest: dict[str, Any]
    data_source: str | None = Field(default=None, alias="dataSource")
    connection_info: dict[str, Any] | None = Field(default=None, alias="connectionInfo")
    permissions: dict[str, Any] = Field(default_factory=dict)
    locale: str | None = None

    model_config = {"populate_by_name": True}


class ProjectContext(BaseModel):
    project_id: str = Field(alias="projectId")
    manifest: dict[str, Any]
    data_source: str = Field(alias="dataSource")
    connection_info: dict[str, Any] = Field(default_factory=dict, alias="connectionInfo")
    permissions: dict[str, Any] = Field(default_factory=dict)
    locale: str | None = None

    model_config = {"populate_by_name": True}


class PlatformConfigUpsert(BaseModel):
    namespace: str
    key: str
    value: dict[str, Any]


class PlatformConfig(BaseModel):
    namespace: str
    key: str
    value: dict[str, Any]


class BootstrapInit(BaseModel):
    workspace_id: str = Field(default="default", alias="workspaceId")
    workspace_name: str = Field(default="Default Workspace", alias="workspaceName")
    admin_email: str = Field(alias="adminEmail")
    admin_display_name: str = Field(default="Administrator", alias="adminDisplayName")
    default_locale: str = Field(default="zh-CN", alias="defaultLocale")

    model_config = {"populate_by_name": True}


class AuditEventCreate(BaseModel):
    event_type: str = Field(alias="eventType")
    actor_id: str | None = Field(default=None, alias="actorId")
    workspace_id: str | None = Field(default=None, alias="workspaceId")
    project_id: str | None = Field(default=None, alias="projectId")
    datasource_id: str | None = Field(default=None, alias="datasourceId")
    request_id: str | None = Field(default=None, alias="requestId")
    status: str = "success"
    action: str
    resource_type: str | None = Field(default=None, alias="resourceType")
    resource_id: str | None = Field(default=None, alias="resourceId")
    metadata: dict[str, Any] = Field(default_factory=dict)

    model_config = {"populate_by_name": True}


class AuditEvent(AuditEventCreate):
    id: int
    created_at: str = Field(alias="createdAt")

    model_config = {"populate_by_name": True}


class AuditEventList(BaseModel):
    items: list[AuditEvent]
