# Superset MCP Tools Design

## Goal

Add a project-scoped Superset MCP tool layer that AskOne can expose to Goose / Ask+ / future intelligent report flows without coupling it to the existing operating dashboard.

## Naming

Superset tools use the `superset.*` namespace. Public MCP names keep the same names because they are already descriptive and avoid AskOne-specific aliases.

## P0 Tools

These tools are required for the first intelligent report demo.

| Tool                           | Purpose                                                                                  | Required input                                                        | Output                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `superset.auth.exchange`       | Verify Superset configuration and return a usable session context summary.               | none                                                                  | `baseUrl`, `authenticated`, `username`            |
| `superset.dataset.resolve`     | Resolve the Superset dataset to use for a SQL-backed chart.                              | `databaseId`, optional `schema`, optional `tableName`, optional `sql` | `databaseId`, optional `datasetId`, `datasetName` |
| `superset.sql.validate`        | Validate SQL shape before chart creation. AskOne still owns read-only execution preview. | `sql`                                                                 | `valid`, `normalizedSql`                          |
| `superset.chart.create`        | Create a chart from SQL, dataset/database context, and chart config.                     | `sql`, `databaseId`, `chartType`, `title`, optional `datasetId`       | `chartId`, `url`, `raw`                           |
| `superset.dashboard.create`    | Create a dashboard shell.                                                                | `title`                                                               | `dashboardId`, `url`, `raw`                       |
| `superset.dashboard.add_chart` | Add a chart to a dashboard.                                                              | `dashboardId`, `chartId`                                              | `dashboardId`, `chartId`, `url`, `raw`            |
| `superset.dashboard.get`       | Read dashboard metadata and URL.                                                         | `dashboardId`                                                         | `dashboardId`, `url`, `raw`                       |

## P1 Tools

These improve editing after the demo path works.

| Tool                               | Purpose                                                           |
| ---------------------------------- | ----------------------------------------------------------------- |
| `superset.chart.update`            | Update chart title, SQL, viz type, params, or datasource binding. |
| `superset.dashboard.update_layout` | Persist layout positions after adding or moving charts.           |
| `superset.dashboard.remove_chart`  | Remove a chart from a dashboard.                                  |
| `superset.dataset.create_virtual`  | Create a virtual dataset for reusable SQL-backed charts.          |

## P2 Tools

These support AI modification of existing reports.

| Tool                                 | Purpose                                                                           |
| ------------------------------------ | --------------------------------------------------------------------------------- |
| `superset.chart.describe`            | Return chart metadata, datasource, params, SQL, and URL in an LLM-friendly shape. |
| `superset.dashboard.describe`        | Return dashboard charts, layout, filters, and URLs in an LLM-friendly shape.      |
| `superset.chart.clone_and_patch`     | Copy an existing chart and apply AI-proposed changes safely.                      |
| `superset.dashboard.clone_and_patch` | Copy a dashboard and apply AI-proposed chart/layout changes safely.               |

## Configuration

The first implementation reads Superset settings from environment variables:

| Variable               | Purpose                                               |
| ---------------------- | ----------------------------------------------------- |
| `SUPERSET_BASE_URL`    | Superset origin, for example `http://localhost:8088`. |
| `SUPERSET_USERNAME`    | Superset username for API login.                      |
| `SUPERSET_PASSWORD`    | Superset password for API login.                      |
| `SUPERSET_PROVIDER`    | Login provider, defaults to `db`.                     |
| `SUPERSET_DATABASE_ID` | Default Superset database id for SQL-backed charts.   |

If configuration is missing, tools return a clear configuration error. They do not fabricate chart or dashboard ids.

## Boundaries

AskOne remains responsible for metadata grounding, SQL generation, SQL editing, read-only preview, model authorization, row filters, and data masking. Superset tools are responsible only for Superset resource validation and creation.

The first implementation does not add database schema, report persistence, dashboard history, or AI report editing. Those belong after the P0 chain is usable.
