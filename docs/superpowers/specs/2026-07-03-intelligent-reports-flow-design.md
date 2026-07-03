# Intelligent Reports Flow Design

## Goal

Add an independent “智能报表” page in AskOne that turns a natural-language request into editable SQL, previews data through the existing AskOne read-only query path, and creates a Superset chart/dashboard.

## Route And Shell

The page lives at `/home/reports`. It reuses the existing Home sidebar and Goose-like workspace style:

- `SiderLayout`
- `useHomeSidebar`
- `AskingWorkbenchModeBar`
- `GooseLikeThreadSurface`
- existing `PreviewData`

The existing `/home/dashboard` operating dashboard flow is not changed.

## Data Flow

1. User enters a natural-language report request.
2. The page calls `/api/intelligent-reports/sql/generate`.
3. The API reads project metadata, business terms, and SQL examples through existing AskOne MCP tools.
4. The API reads the project LLM profile and asks the configured LLM to return SQL JSON.
5. The page stores the generated SQL as both `askoneSql` and `editedSql`.
6. User edits SQL in a textarea.
7. The page calls `/api/intelligent-reports/sql/preview`.
8. The preview API calls `askdata.query`, preserving AskOne read-only SQL policy, model access, row filters, and masking.
9. User chooses chart type and titles.
10. The page calls `/api/intelligent-reports/superset/create`.
11. The create API calls the Superset P0 adapter to validate SQL, create a chart, create a dashboard, add the chart, and return URLs.
12. The page displays Superset ids and links.

## Frontend State Model

```ts
type IntelligentReportState = {
  prompt: string;
  askoneSql: string;
  editedSql: string;
  sqlStatus:
    | "idle"
    | "generating"
    | "ready"
    | "previewing"
    | "previewed"
    | "creating"
    | "created"
    | "error";
  previewData: null | {
    columns: Array<{ name: string; type: string }>;
    data: any[][];
    rowCount?: { returned?: number; total?: number };
  };
  chartConfig: {
    chartType: "table" | "bar" | "line" | "pie";
    chartTitle: string;
    dashboardTitle: string;
  };
  supersetDraft: {
    datasetId?: number;
    chartId?: number;
    dashboardId?: number;
    urls: {
      chart?: string;
      dashboard?: string;
    };
  };
};
```

## API Shape

`POST /api/intelligent-reports/sql/generate`

Input: `{ prompt: string }`

Output: `{ sql: string, notes?: string, metadata?: object }`

`POST /api/intelligent-reports/sql/preview`

Input: `{ sql: string, limit?: number }`

Output: existing `askdata.query` preview payload.

`POST /api/intelligent-reports/superset/create`

Input: `{ sql: string, chartType: string, chartTitle: string, dashboardTitle: string }`

Output: `{ datasetId?, chartId, dashboardId, urls, raw? }`

## Minimal Demo Scope

Included:

- independent page
- natural-language SQL generation
- editable SQL
- AskOne SQL preview
- Superset chart/dashboard create call
- clear missing-configuration errors

Excluded:

- existing dashboard changes
- report persistence
- dashboard history tree
- dataset schema migration
- AI modification of existing reports
