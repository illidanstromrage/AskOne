from __future__ import annotations

import base64
import json
from functools import lru_cache
from typing import Any

import pyarrow as pa

from wren.engine import WrenEngine


def encode_manifest(manifest: dict[str, Any] | str) -> str:
    if isinstance(manifest, str):
        try:
            base64.b64decode(manifest, validate=True)
            return manifest
        except Exception:
            parsed = json.loads(manifest)
            return base64.b64encode(json.dumps(parsed).encode("utf-8")).decode("utf-8")
    return base64.b64encode(json.dumps(manifest).encode("utf-8")).decode("utf-8")


def build_engine(
    *,
    manifest: dict[str, Any] | str,
    data_source: str,
    connection_info: dict[str, Any],
) -> WrenEngine:
    return WrenEngine(
        manifest_str=encode_manifest(manifest),
        data_source=data_source,
        connection_info=connection_info,
    )


def arrow_to_legacy_response(table: pa.Table, dialect_sql: str | None = None) -> dict[str, Any]:
    columns = [
        {"name": field.name, "type": str(field.type)}
        for field in table.schema
    ]
    rows = [
        [row.get(column["name"]) for column in columns]
        for row in table.to_pylist()
    ]
    return {
        "columns": columns,
        "data": rows,
        "rowCount": table.num_rows,
        "dialectSql": dialect_sql,
    }


def execute_raw_query(engine: WrenEngine, sql: str, limit: int | None = None) -> pa.Table:
    connector = engine._get_connector()
    return connector.query(sql, limit)


@lru_cache(maxsize=1)
def package_version() -> str:
    try:
        from importlib.metadata import version

        return version("wren-engine")
    except Exception:
        return "unknown"
