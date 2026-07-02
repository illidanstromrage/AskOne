from __future__ import annotations

import os
from threading import RLock
from typing import Any

import orjson
import psycopg
from psycopg.rows import dict_row

from wren_metadata_service.models import (
    AuditEvent,
    AuditEventCreate,
    PlatformConfig,
    PlatformConfigUpsert,
    ProjectContext,
    ProjectContextUpsert,
)


class ProjectContextStore:
    def upsert(self, payload: ProjectContextUpsert) -> ProjectContext:
        raise NotImplementedError

    def get(self, project_id: str) -> ProjectContext | None:
        raise NotImplementedError

    def delete(self, project_id: str) -> bool:
        raise NotImplementedError

    def upsert_config(self, payload: PlatformConfigUpsert) -> PlatformConfig:
        raise NotImplementedError

    def get_config(self, namespace: str, key: str) -> PlatformConfig | None:
        raise NotImplementedError

    def list_configs(self, namespace: str) -> list[PlatformConfig]:
        raise NotImplementedError

    def delete_config(self, namespace: str, key: str) -> bool:
        raise NotImplementedError

    def create_audit_event(self, payload: AuditEventCreate) -> AuditEvent:
        raise NotImplementedError

    def list_audit_events(
        self,
        *,
        project_id: str | None = None,
        event_type: str | None = None,
        limit: int = 100,
    ) -> list[AuditEvent]:
        raise NotImplementedError


class InMemoryProjectContextStore(ProjectContextStore):
    def __init__(self):
        self._items: dict[str, ProjectContext] = {}
        self._configs: dict[tuple[str, str], PlatformConfig] = {}
        self._audit_events: list[AuditEvent] = []
        self._lock = RLock()

    def upsert(self, payload: ProjectContextUpsert) -> ProjectContext:
        data_source = _normalize_data_source(
            payload.data_source or payload.manifest.get("dataSource")
        )
        context = ProjectContext(
            projectId=payload.project_id,
            manifest=_normalize_manifest_data_source(payload.manifest, data_source),
            dataSource=data_source,
            connectionInfo=payload.connection_info or {},
            permissions=payload.permissions,
            locale=payload.locale,
        )
        with self._lock:
            self._items[payload.project_id] = context
        return context

    def get(self, project_id: str) -> ProjectContext | None:
        with self._lock:
            return self._items.get(project_id)

    def delete(self, project_id: str) -> bool:
        with self._lock:
            return self._items.pop(project_id, None) is not None

    def upsert_config(self, payload: PlatformConfigUpsert) -> PlatformConfig:
        config = PlatformConfig(
            namespace=payload.namespace,
            key=payload.key,
            value=payload.value,
        )
        with self._lock:
            self._configs[(config.namespace, config.key)] = config
        return config

    def get_config(self, namespace: str, key: str) -> PlatformConfig | None:
        with self._lock:
            return self._configs.get((namespace, key))

    def list_configs(self, namespace: str) -> list[PlatformConfig]:
        with self._lock:
            return [
                config
                for (item_namespace, _), config in self._configs.items()
                if item_namespace == namespace
            ]

    def delete_config(self, namespace: str, key: str) -> bool:
        with self._lock:
            return self._configs.pop((namespace, key), None) is not None

    def create_audit_event(self, payload: AuditEventCreate) -> AuditEvent:
        with self._lock:
            event = AuditEvent(
                id=len(self._audit_events) + 1,
                createdAt="",
                **payload.model_dump(by_alias=True),
            )
            self._audit_events.append(event)
            return event

    def list_audit_events(
        self,
        *,
        project_id: str | None = None,
        event_type: str | None = None,
        limit: int = 100,
    ) -> list[AuditEvent]:
        with self._lock:
            events = self._audit_events
            if project_id:
                events = [event for event in events if event.project_id == project_id]
            if event_type:
                events = [event for event in events if event.event_type == event_type]
            return list(reversed(events))[:limit]


class PostgresProjectContextStore(ProjectContextStore):
    def __init__(self, dsn: str):
        self._dsn = dsn
        self._ensure_schema()

    def upsert(self, payload: ProjectContextUpsert) -> ProjectContext:
        data_source = _normalize_data_source(
            payload.data_source or payload.manifest.get("dataSource")
        )
        context = ProjectContext(
            projectId=payload.project_id,
            manifest=_normalize_manifest_data_source(payload.manifest, data_source),
            dataSource=data_source,
            connectionInfo=payload.connection_info or {},
            permissions=payload.permissions,
            locale=payload.locale,
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO project_context (
                    project_id,
                    manifest,
                    data_source,
                    connection_info,
                    permissions,
                    locale,
                    updated_at
                )
                VALUES (%s, %s::jsonb, %s, %s::jsonb, %s::jsonb, %s, now())
                ON CONFLICT (project_id) DO UPDATE SET
                    manifest = EXCLUDED.manifest,
                    data_source = EXCLUDED.data_source,
                    connection_info = EXCLUDED.connection_info,
                    permissions = EXCLUDED.permissions,
                    locale = EXCLUDED.locale,
                    updated_at = now()
                """,
                (
                    context.project_id,
                    _json_dumps(context.manifest),
                    context.data_source,
                    _json_dumps(context.connection_info),
                    _json_dumps(context.permissions),
                    context.locale,
                ),
            )
        return context

    def get(self, project_id: str) -> ProjectContext | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT project_id, manifest, data_source, connection_info, permissions, locale
                FROM project_context
                WHERE project_id = %s
                """,
                (project_id,),
            ).fetchone()
        if not row:
            return None
        data_source = _normalize_data_source(row["data_source"])
        return ProjectContext(
            projectId=row["project_id"],
            manifest=_normalize_manifest_data_source(
                row["manifest"] or {},
                data_source,
            ),
            dataSource=data_source,
            connectionInfo=row["connection_info"] or {},
            permissions=row["permissions"] or {},
            locale=row["locale"],
        )

    def delete(self, project_id: str) -> bool:
        with self._connect() as conn:
            result = conn.execute(
                "DELETE FROM project_context WHERE project_id = %s",
                (project_id,),
            )
            return bool(result.rowcount)

    def upsert_config(self, payload: PlatformConfigUpsert) -> PlatformConfig:
        config = PlatformConfig(
            namespace=payload.namespace,
            key=payload.key,
            value=payload.value,
        )
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO platform_config (namespace, key, value, updated_at)
                VALUES (%s, %s, %s::jsonb, now())
                ON CONFLICT (namespace, key) DO UPDATE SET
                    value = EXCLUDED.value,
                    updated_at = now()
                """,
                (config.namespace, config.key, _json_dumps(config.value)),
            )
        return config

    def get_config(self, namespace: str, key: str) -> PlatformConfig | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT namespace, key, value
                FROM platform_config
                WHERE namespace = %s AND key = %s
                """,
                (namespace, key),
            ).fetchone()
        if not row:
            return None
        return PlatformConfig(
            namespace=row["namespace"],
            key=row["key"],
            value=row["value"] or {},
        )

    def list_configs(self, namespace: str) -> list[PlatformConfig]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT namespace, key, value
                FROM platform_config
                WHERE namespace = %s
                ORDER BY key
                """,
                (namespace,),
            ).fetchall()
        return [
            PlatformConfig(
                namespace=row["namespace"],
                key=row["key"],
                value=row["value"] or {},
            )
            for row in rows
        ]

    def delete_config(self, namespace: str, key: str) -> bool:
        with self._connect() as conn:
            result = conn.execute(
                "DELETE FROM platform_config WHERE namespace = %s AND key = %s",
                (namespace, key),
            )
            return bool(result.rowcount)

    def create_audit_event(self, payload: AuditEventCreate) -> AuditEvent:
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO audit_event (
                    event_type,
                    actor_id,
                    workspace_id,
                    project_id,
                    datasource_id,
                    request_id,
                    status,
                    action,
                    resource_type,
                    resource_id,
                    metadata
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
                RETURNING id, created_at, event_type, actor_id, workspace_id, project_id,
                          datasource_id, request_id, status, action, resource_type,
                          resource_id, metadata
                """,
                (
                    payload.event_type,
                    payload.actor_id,
                    payload.workspace_id,
                    payload.project_id,
                    payload.datasource_id,
                    payload.request_id,
                    payload.status,
                    payload.action,
                    payload.resource_type,
                    payload.resource_id,
                    _json_dumps(payload.metadata),
                ),
            ).fetchone()
        return _audit_from_row(row)

    def list_audit_events(
        self,
        *,
        project_id: str | None = None,
        event_type: str | None = None,
        limit: int = 100,
    ) -> list[AuditEvent]:
        conditions = []
        params = []
        if project_id:
            conditions.append("project_id = %s")
            params.append(project_id)
        if event_type:
            conditions.append("event_type = %s")
            params.append(event_type)

        where = "WHERE " + " AND ".join(conditions) if conditions else ""
        params.append(max(1, min(limit, 500)))
        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT id, created_at, event_type, actor_id, workspace_id, project_id,
                       datasource_id, request_id, status, action, resource_type,
                       resource_id, metadata
                FROM audit_event
                {where}
                ORDER BY created_at DESC
                LIMIT %s
                """,
                tuple(params),
            ).fetchall()
        return [_audit_from_row(row) for row in rows]

    def _ensure_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS project_context (
                    project_id text PRIMARY KEY,
                    manifest jsonb NOT NULL DEFAULT '{}'::jsonb,
                    data_source text NOT NULL,
                    connection_info jsonb NOT NULL DEFAULT '{}'::jsonb,
                    permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
                    locale text,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now()
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS platform_config (
                    namespace text NOT NULL,
                    key text NOT NULL,
                    value jsonb NOT NULL DEFAULT '{}'::jsonb,
                    created_at timestamptz NOT NULL DEFAULT now(),
                    updated_at timestamptz NOT NULL DEFAULT now(),
                    PRIMARY KEY (namespace, key)
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_event (
                    id bigserial PRIMARY KEY,
                    event_type text NOT NULL,
                    actor_id text,
                    workspace_id text,
                    project_id text,
                    datasource_id text,
                    request_id text,
                    status text NOT NULL,
                    action text NOT NULL,
                    resource_type text,
                    resource_id text,
                    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
                    created_at timestamptz NOT NULL DEFAULT now()
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_audit_event_project_created ON audit_event(project_id, created_at DESC)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_audit_event_type_created ON audit_event(event_type, created_at DESC)"
            )

    def _connect(self):
        return psycopg.connect(self._dsn, autocommit=True, row_factory=dict_row)


def create_project_context_store() -> ProjectContextStore:
    dsn = os.getenv("METADATA_DATABASE_URL")
    if dsn:
        return PostgresProjectContextStore(dsn)
    return InMemoryProjectContextStore()


def _normalize_data_source(data_source: Any) -> str:
    if not data_source:
        return "duckdb"
    normalized = str(data_source).lower()
    return "duckdb" if normalized == "local_file" else normalized


def _normalize_manifest_data_source(
    manifest: dict[str, Any], data_source: str
) -> dict[str, Any]:
    return {**(manifest or {}), "dataSource": data_source}


def _json_dumps(value: dict[str, Any]) -> str:
    return orjson.dumps(value).decode("utf-8")


def _audit_from_row(row: dict[str, Any]) -> AuditEvent:
    return AuditEvent(
        id=row["id"],
        createdAt=row["created_at"].isoformat()
        if hasattr(row["created_at"], "isoformat")
        else str(row["created_at"]),
        eventType=row["event_type"],
        actorId=row["actor_id"],
        workspaceId=row["workspace_id"],
        projectId=row["project_id"],
        datasourceId=row["datasource_id"],
        requestId=row["request_id"],
        status=row["status"],
        action=row["action"],
        resourceType=row["resource_type"],
        resourceId=row["resource_id"],
        metadata=row["metadata"] or {},
    )
