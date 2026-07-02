from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class QueryRequest(BaseModel):
    project_id: str | None = Field(default=None, alias="projectId")
    data_source: str = Field(alias="dataSource")
    manifest: dict[str, Any] | str
    connection_info: dict[str, Any] = Field(default_factory=dict, alias="connectionInfo")
    sql: str
    limit: int | None = 100
    properties: dict[str, Any] | None = None

    model_config = {"populate_by_name": True}


class LegacyMdlRequest(BaseModel):
    sql: str
    manifest: dict[str, Any] | str
    limit: int | None = 100
    data_source: str | None = Field(default=None, alias="dataSource")
    connection_info: dict[str, Any] | None = Field(default=None, alias="connectionInfo")
    properties: dict[str, Any] | None = None
    modeling_only: bool | None = Field(default=None, alias="modelingOnly")

    model_config = {"populate_by_name": True}


class ColumnMetadata(BaseModel):
    name: str
    type: str


class QueryResponse(BaseModel):
    columns: list[ColumnMetadata]
    data: list[list[Any]]
    row_count: int = Field(alias="rowCount")
    dialect_sql: str | None = Field(default=None, alias="dialectSql")

    model_config = {"populate_by_name": True}


class DryPlanResponse(BaseModel):
    dialect_sql: str = Field(alias="dialectSql")

    model_config = {"populate_by_name": True}


class DryRunColumn(BaseModel):
    name: str
    type: str


class ErrorResponse(BaseModel):
    message: str
    code: str | None = None
    phase: str | None = None
    dialect_sql: str | None = Field(default=None, alias="dialectSql")

    model_config = {"populate_by_name": True}
