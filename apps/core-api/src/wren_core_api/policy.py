from __future__ import annotations

import os
import re

from wren_core_api.models import QueryRequest


MAX_QUERY_LIMIT = int(os.getenv("WREN_MAX_QUERY_LIMIT", "1000"))
FORBIDDEN_SQL_PATTERN = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE|MERGE|COPY|CALL|EXEC|GRANT|REVOKE|VACUUM|ANALYZE)\b",
    re.IGNORECASE,
)
ALLOWED_START_PATTERN = re.compile(r"^\s*(SELECT|WITH)\b", re.IGNORECASE | re.DOTALL)


class PolicyViolation(ValueError):
    def __init__(self, message: str, code: str = "POLICY_VIOLATION"):
        super().__init__(message)
        self.code = code
        self.phase = "SQL_POLICY"
        self.metadata = {}


def apply_query_policy(payload: QueryRequest) -> QueryRequest:
    sql = payload.sql or ""
    if not ALLOWED_START_PATTERN.search(sql):
        raise PolicyViolation("Only SELECT/WITH queries are allowed")
    if FORBIDDEN_SQL_PATTERN.search(sql):
        raise PolicyViolation("Query contains forbidden SQL operation")

    limit = payload.limit
    if limit is None:
        limit = MAX_QUERY_LIMIT
    if limit < 1:
        raise PolicyViolation("Query limit must be greater than 0")
    if limit > MAX_QUERY_LIMIT:
        limit = MAX_QUERY_LIMIT

    return QueryRequest(
        projectId=payload.project_id,
        dataSource=payload.data_source,
        manifest=payload.manifest,
        connectionInfo=payload.connection_info,
        sql=payload.sql,
        limit=limit,
        properties=payload.properties,
    )
