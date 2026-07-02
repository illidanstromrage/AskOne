from __future__ import annotations

import logging
import os
import urllib.error
import urllib.request
from typing import Any

import orjson

logger = logging.getLogger("wren-core-api")


def resolve_project_context(project_id: str | None) -> dict[str, Any] | None:
    endpoint = os.getenv("WREN_METADATA_ENDPOINT", "").rstrip("/")
    if not endpoint or not project_id:
        return None

    url = f"{endpoint}/v1/projects/{project_id}/context"
    headers = {}
    if token := os.getenv("WREN_METADATA_SERVICE_TOKEN"):
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers=headers)

    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return orjson.loads(response.read())
    except urllib.error.HTTPError as exc:
        logger.warning(
            "Metadata service returned %s for project_id=%s", exc.code, project_id
        )
        return None
    except urllib.error.URLError as exc:
        logger.warning(
            "Metadata service is unavailable for project_id=%s: %s", project_id, exc
        )
        return None
    except Exception:
        logger.exception("Failed to resolve project context for project_id=%s", project_id)
        return None
