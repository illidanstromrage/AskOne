from __future__ import annotations

import hashlib
import json
import logging
import os
import urllib.request
from typing import Any

logger = logging.getLogger("wren-core-api")


def emit_audit_event(
    *,
    event_type: str,
    action: str,
    status: str,
    project_id: str | None,
    datasource_id: str | None = None,
    request_id: str | None = None,
    actor_id: str | None = None,
    workspace_id: str | None = None,
    resource_type: str | None = None,
    resource_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    endpoint = os.getenv("WREN_METADATA_ENDPOINT", "").rstrip("/")
    if not endpoint:
        return

    payload = {
        "eventType": event_type,
        "actorId": actor_id,
        "workspaceId": workspace_id,
        "projectId": project_id,
        "datasourceId": datasource_id,
        "requestId": request_id,
        "status": status,
        "action": action,
        "resourceType": resource_type,
        "resourceId": resource_id,
        "metadata": metadata or {},
    }
    data = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if token := os.getenv("WREN_METADATA_SERVICE_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"

    request = urllib.request.Request(
        f"{endpoint}/v1/audit/events",
        data=data,
        headers=headers,
        method="POST",
    )
    try:
        urllib.request.urlopen(request, timeout=2).read()
    except Exception:
        logger.warning("Failed to emit audit event", exc_info=True)


def sql_hash(sql: str) -> str:
    return hashlib.sha256(sql.encode("utf-8")).hexdigest()
