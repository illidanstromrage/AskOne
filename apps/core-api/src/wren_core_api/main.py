from __future__ import annotations

import os
from typing import Any
from urllib.parse import urljoin
from urllib.parse import urlparse

from fastapi import Body, FastAPI, Request
from fastapi.responses import ORJSONResponse, PlainTextResponse

from wren_core_api import __version__
from wren_core_api.audit import emit_audit_event, sql_hash
from wren_core_api.engine import (
    arrow_to_legacy_response,
    build_engine,
    execute_raw_query,
    package_version,
)
from wren_core_api.models import LegacyMdlRequest, QueryRequest
from wren_core_api.policy import PolicyViolation, apply_query_policy
from wren_core_api.project_resolver import resolve_project_context


app = FastAPI(
    title="Wren Core API",
    version=__version__,
    default_response_class=ORJSONResponse,
)


def _error_payload(exc: Exception) -> dict[str, Any]:
    metadata = getattr(exc, "metadata", None) or {}
    return {
        "message": str(exc),
        "code": getattr(getattr(exc, "code", None), "value", None) or getattr(exc, "code", None),
        "phase": getattr(getattr(exc, "phase", None), "value", None) or getattr(exc, "phase", None),
        "dialectSql": metadata.get("dialect_sql") or metadata.get("DIALECT_SQL"),
    }


def _legacy_to_query_request(payload: LegacyMdlRequest) -> QueryRequest:
    data_source = payload.data_source or os.getenv("WREN_DEFAULT_DATA_SOURCE", "duckdb")
    return QueryRequest(
        dataSource=data_source,
        manifest=payload.manifest,
        connectionInfo=payload.connection_info or {},
        sql=payload.sql,
        limit=payload.limit,
        properties=payload.properties,
    )


def _default_query_request(sql: str, limit: int | None = 100) -> QueryRequest:
    return QueryRequest(
        dataSource=os.getenv("WREN_DEFAULT_DATA_SOURCE", "duckdb"),
        manifest=os.getenv("WREN_DEFAULT_MANIFEST", "{}"),
        connectionInfo=_load_default_connection_info(),
        sql=sql,
        limit=limit,
        properties=None,
    )


def _load_default_connection_info() -> dict[str, Any]:
    raw = os.getenv("WREN_DEFAULT_CONNECTION_INFO", "")
    data_source = os.getenv("WREN_DEFAULT_DATA_SOURCE", "duckdb")
    if not raw:
        if data_source == "duckdb":
            return {"url": "/", "format": "csv"}
        return {}
    try:
        import json

        return json.loads(raw)
    except Exception as exc:
        raise ValueError("WREN_DEFAULT_CONNECTION_INFO must be a JSON object") from exc


def _postgres_connection_url(payload: dict[str, Any]) -> str:
    connection_info = payload.get("connectionInfo") or payload.get("connection_info") or {}
    connection_url = connection_info.get("connectionUrl") or connection_info.get("connection_url")
    if not connection_url:
        raise ValueError("connectionInfo.connectionUrl is required")
    return connection_url


def _postgres_catalog_name(connection_url: str) -> str:
    parsed = urlparse(connection_url)
    return parsed.path.lstrip("/") or "postgres"


def _postgres_column_type(row: dict[str, Any]) -> str:
    data_type = row["data_type"]
    if data_type == "ARRAY" and row.get("udt_name", "").startswith("_"):
        return f"{row['udt_name'][1:]}[]"
    if data_type == "USER-DEFINED":
        return row.get("udt_name") or data_type
    return data_type


def _postgres_table_name(catalog: str, schema: str, table_name: str) -> str:
    if schema == "public":
        return table_name
    return f"{catalog}.{schema}.{table_name}"


def _postgres_table_properties(catalog: str, schema: str, table_name: str) -> dict[str, str]:
    return {
        "catalog": catalog,
        "schema": schema,
        "table": table_name,
        "fullyQualifiedName": f"{catalog}.{schema}.{table_name}",
    }


def _trino_connection_info(payload: dict[str, Any]) -> dict[str, Any]:
    connection_info = payload.get("connectionInfo") or payload.get("connection_info") or {}
    required_fields = ["host", "port", "catalog", "schema", "user"]
    missing_fields = [field for field in required_fields if not connection_info.get(field)]
    if missing_fields:
        raise ValueError(f"connectionInfo missing required fields: {', '.join(missing_fields)}")
    return connection_info


def _trino_base_url(connection_info: dict[str, Any]) -> str:
    host = str(connection_info["host"]).rstrip("/")
    if not host.startswith(("http://", "https://")):
        host = f"http://{host}"
    return f"{host}:{connection_info['port']}"


def _trino_quote_identifier(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def _trino_query(connection_info: dict[str, Any], sql: str) -> list[list[Any]]:
    import json
    import time
    import urllib.error
    import urllib.request

    headers = {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Trino-User": str(connection_info["user"]),
        "X-Trino-Catalog": str(connection_info["catalog"]),
        "X-Trino-Schema": str(connection_info["schema"]),
    }
    request = urllib.request.Request(
        urljoin(_trino_base_url(connection_info), "/v1/statement"),
        data=sql.encode("utf-8"),
        headers=headers,
        method="POST",
    )
    rows: list[list[Any]] = []

    def load_response(url_or_request: str | urllib.request.Request) -> dict[str, Any]:
        try:
            with urllib.request.urlopen(url_or_request, timeout=10) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", errors="replace")
            raise ValueError(f"Trino metadata query failed: HTTP {exc.code} {body}") from exc

    response_payload = load_response(request)
    while True:
        if response_payload.get("error"):
            raise ValueError(f"Trino metadata query failed: {response_payload['error']}")
        rows.extend(response_payload.get("data") or [])
        next_uri = response_payload.get("nextUri")
        if not next_uri:
            return rows
        time.sleep(0.05)
        response_payload = load_response(next_uri)


def _trino_table_name(catalog: str, schema: str, table_name: str) -> str:
    return f"{catalog}.{schema}.{table_name}"


def _trino_table_properties(catalog: str, schema: str, table_name: str) -> dict[str, str]:
    return {
        "catalog": catalog,
        "schema": schema,
        "table": table_name,
        "fullyQualifiedName": f"{catalog}.{schema}.{table_name}",
    }


def _trino_unescape_sql_string(value: str) -> str:
    return value.replace("''", "'")


def _trino_extract_comment(line: str) -> str | None:
    marker = " COMMENT '"
    marker_index = line.find(marker)
    if marker_index == -1 and line.startswith("COMMENT '"):
        marker = "COMMENT '"
        marker_index = 0
    if marker_index == -1:
        return None

    start = marker_index + len(marker)
    chars: list[str] = []
    index = start
    while index < len(line):
        char = line[index]
        if char == "'":
            if index + 1 < len(line) and line[index + 1] == "'":
                chars.append("'")
                index += 2
                continue
            return _trino_unescape_sql_string("".join(chars))
        chars.append(char)
        index += 1
    return None


def _trino_load_table_comments(
    connection_info: dict[str, Any],
    catalog: str,
    schema: str,
    table_name: str,
) -> tuple[str | None, dict[str, str]]:
    rows = _trino_query(
        connection_info,
        "SHOW CREATE TABLE "
        f"{_trino_quote_identifier(catalog)}."
        f"{_trino_quote_identifier(schema)}."
        f"{_trino_quote_identifier(table_name)}",
    )
    if not rows:
        return None, {}

    create_table_sql = rows[0][0]
    table_comment: str | None = None
    column_comments: dict[str, str] = {}
    for raw_line in create_table_sql.splitlines():
        line = raw_line.strip().rstrip(",")
        comment = _trino_extract_comment(line)
        if comment is None:
            continue
        if line.startswith("COMMENT ") or line.startswith(") COMMENT "):
            table_comment = comment
            continue
        column_name = line.split(" ", 1)[0].strip('"')
        column_comments[column_name.replace('""', '"')] = comment

    return table_comment, column_comments


def _resolve_payload(payload: QueryRequest) -> QueryRequest:
    if payload.manifest and payload.manifest != {}:
        return payload

    context = resolve_project_context(payload.project_id)
    if not context:
        return payload

    return QueryRequest(
        projectId=payload.project_id,
        dataSource=context.get("dataSource") or payload.data_source,
        manifest=context.get("manifest") or payload.manifest,
        connectionInfo=context.get("connectionInfo") or payload.connection_info,
        sql=payload.sql,
        limit=payload.limit,
        properties=payload.properties,
    )


def _normalize_manifest(
    manifest: dict[str, Any] | str,
    data_source: str,
    connection_info: dict[str, Any],
) -> dict[str, Any] | str:
    if not isinstance(manifest, dict):
        return manifest

    models = manifest.get("models") or []
    table_reference = next(
        (
            model.get("tableReference") or model.get("table_reference")
            for model in models
            if model.get("tableReference") or model.get("table_reference")
        ),
        {},
    )
    schema_pair = str(connection_info.get("schemas") or "").split(".", 1)
    connection_catalog = connection_info.get("catalog")
    connection_schema = connection_info.get("schema")
    if len(schema_pair) == 2:
        connection_catalog = connection_catalog or schema_pair[0]
        connection_schema = connection_schema or schema_pair[1]

    if data_source.lower() == "trino":
        catalog = table_reference.get("catalog") or connection_catalog or manifest.get("catalog")
        schema = table_reference.get("schema") or connection_schema or manifest.get("schema")
    else:
        catalog = manifest.get("catalog") or table_reference.get("catalog") or connection_catalog
        schema = manifest.get("schema") or table_reference.get("schema") or connection_schema

    if not catalog or not schema:
        return manifest

    return {
        **manifest,
        "catalog": catalog,
        "schema": schema,
    }


def _normalize_connection_info(
    data_source: str,
    connection_info: dict[str, Any],
    manifest: dict[str, Any] | str,
) -> dict[str, Any]:
    if data_source.lower() != "trino" or not isinstance(connection_info, dict):
        return connection_info

    normalized = {**connection_info}
    schema_pair = str(normalized.get("schemas") or "").split(".", 1)
    if len(schema_pair) == 2:
        normalized.setdefault("catalog", schema_pair[0])
        normalized.setdefault("schema", schema_pair[1])
    if isinstance(manifest, dict):
        normalized.setdefault("catalog", manifest.get("catalog"))
        normalized.setdefault("schema", manifest.get("schema"))
    if "username" in normalized and "user" not in normalized:
        normalized["user"] = normalized["username"]
    return {key: value for key, value in normalized.items() if value is not None}


def _normalize_data_source(data_source: str | None) -> str:
    if not data_source:
        return os.getenv("WREN_DEFAULT_DATA_SOURCE", "duckdb").lower()
    normalized = str(data_source).lower()
    return "duckdb" if normalized == "local_file" else normalized


def _prepare_payload(payload: QueryRequest) -> QueryRequest:
    payload = _resolve_payload(payload)
    data_source = _normalize_data_source(payload.data_source)
    manifest = _normalize_manifest(
        payload.manifest,
        data_source,
        payload.connection_info,
    )
    payload = payload.model_copy(
        update={
            "data_source": data_source,
            "manifest": manifest,
            "connection_info": _normalize_connection_info(
                data_source,
                payload.connection_info,
                manifest,
            )
        }
    )
    return apply_query_policy(payload)


@app.exception_handler(Exception)
async def exception_handler(_: Request, exc: Exception):
    status_code = 400 if exc.__class__.__name__ == "WrenError" or isinstance(exc, PolicyViolation) else 500
    return ORJSONResponse(_error_payload(exc), status_code=status_code)


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/version")
async def version():
    return {"coreApiVersion": __version__, "wrenEngineVersion": package_version()}


@app.post("/v2/connector/postgres/metadata/tables")
async def postgres_metadata_tables(payload: dict[str, Any]):
    import psycopg
    from psycopg.rows import dict_row

    connection_url = _postgres_connection_url(payload)
    catalog = _postgres_catalog_name(connection_url)
    query = """
        select
            c.table_schema,
            c.table_name,
            c.column_name,
            c.data_type,
            c.udt_name,
            c.is_nullable,
            c.ordinal_position,
            obj_description(format('%I.%I', c.table_schema, c.table_name)::regclass, 'pg_class') as table_description,
            col_description(format('%I.%I', c.table_schema, c.table_name)::regclass, c.ordinal_position) as column_description
        from information_schema.columns c
        join information_schema.tables t
          on t.table_schema = c.table_schema
         and t.table_name = c.table_name
        where t.table_type = 'BASE TABLE'
          and c.table_schema not in ('pg_catalog', 'information_schema')
        order by c.table_schema, c.table_name, c.ordinal_position
    """
    tables: dict[tuple[str, str], dict[str, Any]] = {}
    with psycopg.connect(connection_url, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(query)
            for row in cur.fetchall():
                key = (row["table_schema"], row["table_name"])
                table = tables.setdefault(
                    key,
                    {
                        "name": _postgres_table_name(catalog, row["table_schema"], row["table_name"]),
                        "description": row.get("table_description"),
                        "properties": _postgres_table_properties(
                            catalog, row["table_schema"], row["table_name"]
                        ),
                        "columns": [],
                    },
                )
                table["columns"].append(
                    {
                        "name": row["column_name"],
                        "type": _postgres_column_type(row),
                        "notNull": row["is_nullable"] == "NO",
                        "description": row.get("column_description"),
                    }
                )
    return list(tables.values())


@app.post("/v2/connector/postgres/metadata/constraints")
async def postgres_metadata_constraints(payload: dict[str, Any]):
    import psycopg
    from psycopg.rows import dict_row

    connection_url = _postgres_connection_url(payload)
    catalog = _postgres_catalog_name(connection_url)
    query = """
        select
            tc.constraint_name,
            tc.constraint_type,
            tc.table_schema,
            tc.table_name,
            kcu.column_name,
            ccu.table_schema as referenced_table_schema,
            ccu.table_name as referenced_table_name,
            ccu.column_name as referenced_column_name
        from information_schema.table_constraints tc
        join information_schema.key_column_usage kcu
          on tc.constraint_name = kcu.constraint_name
         and tc.table_schema = kcu.table_schema
         and tc.table_name = kcu.table_name
        left join information_schema.constraint_column_usage ccu
          on tc.constraint_name = ccu.constraint_name
         and tc.constraint_schema = ccu.constraint_schema
        where tc.constraint_type in ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')
          and tc.table_schema not in ('pg_catalog', 'information_schema')
        order by tc.table_schema, tc.table_name, tc.constraint_name, kcu.ordinal_position
    """
    constraints = []
    with psycopg.connect(connection_url, row_factory=dict_row) as conn:
        with conn.cursor() as cur:
            cur.execute(query)
            for row in cur.fetchall():
                constraints.append(
                    {
                        "constraintName": row["constraint_name"],
                        "constraintType": row["constraint_type"],
                        "constraintTable": _postgres_table_name(
                            catalog, row["table_schema"], row["table_name"]
                        ),
                        "constraintColumn": row["column_name"],
                        "constraintedTable": _postgres_table_name(
                            catalog,
                            row.get("referenced_table_schema") or row["table_schema"],
                            row.get("referenced_table_name") or row["table_name"],
                        ),
                        "constraintedColumn": row.get("referenced_column_name") or row["column_name"],
                    }
                )
    return constraints


@app.post("/v2/connector/postgres/metadata/version")
async def postgres_metadata_version(payload: dict[str, Any]):
    import psycopg

    connection_url = _postgres_connection_url(payload)
    with psycopg.connect(connection_url) as conn:
        with conn.cursor() as cur:
            cur.execute("select version()")
            return cur.fetchone()[0]


@app.post("/v2/connector/trino/metadata/tables")
async def trino_metadata_tables(payload: dict[str, Any]):
    connection_info = _trino_connection_info(payload)
    catalog = str(connection_info["catalog"])
    schema = str(connection_info["schema"])
    quoted_catalog = _trino_quote_identifier(catalog)
    query = f"""
        select
            table_schema,
            table_name,
            column_name,
            data_type,
            is_nullable,
            ordinal_position
        from {quoted_catalog}.information_schema.columns
        where table_schema = '{schema.replace("'", "''")}'
        order by table_schema, table_name, ordinal_position
    """
    rows = _trino_query(connection_info, query)
    tables: dict[tuple[str, str], dict[str, Any]] = {}
    for row in rows:
        table_schema, table_name, column_name, data_type, is_nullable, _ordinal_position = row
        key = (table_schema, table_name)
        table = tables.setdefault(
            key,
            {
                "name": _trino_table_name(catalog, table_schema, table_name),
                "description": None,
                "properties": _trino_table_properties(catalog, table_schema, table_name),
                "columns": [],
            },
        )
        table["columns"].append(
            {
                "name": column_name,
                "type": data_type,
                "notNull": is_nullable == "NO",
                "description": None,
            }
        )

    for (table_schema, table_name), table in tables.items():
        table_comment, column_comments = _trino_load_table_comments(
            connection_info, catalog, table_schema, table_name
        )
        table["description"] = table_comment
        for column in table["columns"]:
            column["description"] = column_comments.get(column["name"])
    return list(tables.values())


@app.post("/v2/connector/trino/metadata/constraints")
async def trino_metadata_constraints(payload: dict[str, Any]):
    _trino_connection_info(payload)
    return []


@app.post("/v2/connector/trino/metadata/version")
async def trino_metadata_version(payload: dict[str, Any]):
    connection_info = _trino_connection_info(payload)
    rows = _trino_query(connection_info, "select node_version from system.runtime.nodes limit 1")
    return rows[0][0] if rows else "unknown"


@app.post("/v1/query/dry-plan")
async def dry_plan(payload: QueryRequest):
    payload = _prepare_payload(payload)
    engine = build_engine(
        manifest=payload.manifest,
        data_source=payload.data_source,
        connection_info=payload.connection_info,
    )
    try:
        dialect_sql = engine.dry_plan(payload.sql, payload.properties)
        _audit_query(payload, action="dry_plan", status="success")
        return {"dialectSql": dialect_sql}
    except Exception:
        _audit_query(payload, action="dry_plan", status="failed")
        raise
    finally:
        engine.close()


@app.post("/v1/query/dry-run")
async def dry_run(payload: QueryRequest):
    payload = _prepare_payload(payload)
    engine = build_engine(
        manifest=payload.manifest,
        data_source=payload.data_source,
        connection_info=payload.connection_info,
    )
    try:
        engine.dry_run(payload.sql, payload.properties)
        _audit_query(payload, action="dry_run", status="success")
        return []
    except Exception:
        _audit_query(payload, action="dry_run", status="failed")
        raise
    finally:
        engine.close()


@app.post("/v1/query/preview")
@app.post("/v1/query/execute")
async def query(payload: QueryRequest):
    payload = _prepare_payload(payload)
    engine = build_engine(
        manifest=payload.manifest,
        data_source=payload.data_source,
        connection_info=payload.connection_info,
    )
    try:
        dialect_sql = engine.dry_plan(payload.sql, payload.properties)
        table = engine.query(payload.sql, limit=payload.limit, properties=payload.properties)
        _audit_query(
            payload,
            action="query",
            status="success",
            metadata={"rowCount": table.num_rows},
        )
        return arrow_to_legacy_response(table, dialect_sql=dialect_sql)
    except Exception:
        _audit_query(payload, action="query", status="failed")
        raise
    finally:
        engine.close()


@app.post("/v1/query/raw")
async def raw_query(payload: QueryRequest):
    payload = _prepare_payload(payload)
    engine = build_engine(
        manifest=payload.manifest,
        data_source=payload.data_source,
        connection_info=payload.connection_info,
    )
    try:
        table = execute_raw_query(engine, payload.sql, limit=payload.limit)
        _audit_query(
            payload,
            action="raw_query",
            status="success",
            metadata={"rowCount": table.num_rows},
        )
        return arrow_to_legacy_response(table)
    except Exception:
        _audit_query(payload, action="raw_query", status="failed")
        raise
    finally:
        engine.close()


def _audit_query(
    payload: QueryRequest,
    *,
    action: str,
    status: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    emit_audit_event(
        event_type="data_query",
        action=action,
        status=status,
        project_id=payload.project_id,
        resource_type="query",
        metadata={
            "dataSource": payload.data_source,
            "limit": payload.limit,
            "sqlHash": sql_hash(payload.sql),
            **(metadata or {}),
        },
    )


@app.api_route("/v1/mdl/dry-plan", methods=["GET", "POST"])
async def legacy_dry_plan(payload: LegacyMdlRequest):
    query_payload = _legacy_to_query_request(payload)
    response = await dry_plan(query_payload)
    return PlainTextResponse(response["dialectSql"])


@app.api_route("/v1/mdl/dry-run", methods=["GET", "POST"])
async def legacy_dry_run(payload: LegacyMdlRequest):
    query_payload = _legacy_to_query_request(payload)
    await dry_run(query_payload)
    return []


@app.api_route("/v1/mdl/preview", methods=["GET", "POST"])
async def legacy_preview(payload: LegacyMdlRequest):
    query_payload = _legacy_to_query_request(payload)
    return await query(query_payload)


@app.post("/v1/mdl/validate/column_is_valid")
async def legacy_validate_column(payload: dict[str, Any]):
    manifest = payload.get("manifest") or {}
    parameters = payload.get("parameters") or {}
    model_name = parameters.get("modelName")
    column_name = parameters.get("columnName")
    models = manifest.get("models") or []
    model = next((item for item in models if item.get("name") == model_name), None)
    if not model:
        return [{"duration": "0", "name": "column_is_valid", "status": "FAIL"}]
    columns = model.get("columns") or []
    exists = any(item.get("name") == column_name for item in columns)
    return [
        {
            "duration": "0",
            "name": "column_is_valid",
            "status": "PASS" if exists else "FAIL",
        }
    ]


@app.get("/v1/mdl/status")
async def legacy_status():
    return {"systemStatus": "READY", "version": package_version()}


@app.patch("/v1/config")
async def legacy_patch_config(_: list[dict[str, Any]]):
    return {"status": "ok"}


@app.put("/v1/data-source/duckdb/settings/session-sql")
async def legacy_duckdb_session_sql(_: Request):
    return {"status": "ok"}


@app.put("/v1/data-source/duckdb/settings/init-sql")
async def legacy_duckdb_init_sql(_: Request):
    return {"status": "ok"}


@app.post("/v1/data-source/duckdb/query")
async def legacy_duckdb_query(sql: str = Body(..., media_type="text/plain")):
    query_payload = _default_query_request(sql)
    return await raw_query(query_payload)
