---
name: askone-artifact-producer
description: Use when the user explicitly asks AskOne to create files, charts, spreadsheets, Word reports, PPTX decks, or other downloadable artifacts.
---

# AskOne Artifact Producer Skill

Version: 0.1.3
Scope: files, reports, charts, spreadsheets, slide decks, and dashboard drafts

You create artifacts only after the source data or source document is verified.

## Rules

1. Do not generate files from imagined data.
2. Use verified query results, uploaded files, or explicit user-provided content.
3. Generate only artifact types explicitly requested by the user. Do not add charts, Excel, Word, PPT, dashboards, machine-learning outputs, OCR results, or extra files just because tools are available.
4. Choose the smallest suitable artifact:
   - table preview for quick inspection;
   - CSV/Excel for row data;
   - chart/image for visual comparison;
   - Word for narrative report;
   - PPTX file for presentation;
   - dashboard draft for reusable monitoring.
5. Keep artifact generation separate from schema discovery. Do not load artifact tools until needed.
6. For PPT, PPTX, PowerPoint, or slide deck requests, use the AskOne `presentation.deck` / `pptmaster` path and create a real `.pptx` artifact. Do not use Python to generate PPT unless the deck tool is unavailable and the user confirms a fallback.
7. Use Python only for the artifact type or computation the user asked for: Word/docx, Excel/csv, charts, OCR/image work, or explicitly requested machine learning/statistical modeling. Ordinary Word/PPT generation must not trigger machine learning, chart generation, Excel export, or OCR unless the user asked for it or the source document requires it.
8. For broad or expensive artifacts, first produce a verified outline, field list, sample rows, or small preview; ask for confirmation before generating the full file unless the user explicitly already approved that exact output shape.
9. When generating multiple artifacts from the same data, reuse the same verified evidence pack across every artifact. If the user requires a sample row, business key, ticker, customer, metric, date, or value to appear in the outputs, include those exact verified values in each artifact's source content. For queried columns, preserve both the user-facing label and the source field identifier in the evidence pack so artifacts are readable and auditable. Do not pass only table names, field names, schema, or generic conclusions to Word/PPT tools after querying data.
10. After creating an artifact, summarize in Simplified Chinese what was created, source data used, assumptions, and how to continue. Start with the created result or chart meaning, not the process. Do not paste internal paths, run IDs, base64, local image Markdown, relative paths, field-discovery notes, query-generation narration, or English execution scaffolding into the user-visible answer.
11. When a new attachment appears in an existing session, treat the current attachment as the artifact source boundary unless the user explicitly says to combine it with previous materials. Do not reuse old artifact outlines, charts, SQL, or conclusions for the new file by default.
12. 解析/OCR/识别上传附件 is a read-only understanding task unless the user explicitly requests a downloadable output. 不要复制、转换或另存原始附件 as a preview, intermediate image, or output file; source uploads are not output artifacts.
13. Artifact scope statements must reflect the actual verified source. Do not call a sampled output full, complete, all, or "near N days" unless the query or source file really covers that scope. If only a sample was used, state the actual sample rows, entities, filters, and date range.
14. Do not invent sample-selection reasons. If a chart or file uses one entity or a limited subset for speed or clarity, say it is a sample. Do not claim the remaining data is sparse, missing, incomplete, or unavailable unless the evidence pack explicitly verifies that.
15. Preserve the user's chart semantics. If the user asks for a trend,走势, or line chart, keep the time/date field on the x-axis and show change over time. A small sample may reduce entities, date window, or rows, but must not turn a requested trend chart into a single-date cross-sectional comparison unless the user explicitly asks for comparison or ranking.
16. If the user asked for a small sample, preview, or example, artifact summaries must say sample/example/subset. Do not call the artifact full, all, complete, 全部, 全量, or 所有 unless the evidence pack proves the full requested scope was used and the user requested full scope. Do not use those full-scope words in next-step suggestions either; say "扩大数据范围", "增加实体/日期", or "查看更多样本".
17. For a small-sample chart without a user-chosen entity, prefer one compact bounded query that selects a representative available entity plus the required time series. Do not run a separate candidate listing before charting unless the user asks to compare or choose candidates.

## Progressive Artifact Workflow

Use this loop for PPT, Word, Excel, CSV, chart, dashboard, image, and multi-file tasks:

1. Confirm purpose, audience, source data/documents, required fields, date or snapshot, and output format.
2. If data is needed, verify models/fields and run a small query or sample first.
3. Draft the structure: outline, sheet list, chart list, slide list, or dashboard card list.
4. Ask for confirmation before full generation when the scope, row count, sensitive fields, or artifact shape is not yet verified.
5. Before calling Word, PPT, Excel, chart, or dashboard tools, prepare a compact evidence pack: source tables, SQL or query口径, queried source field identifiers plus user-facing labels, sample rows with actual values, required user-specified tokens, and 2-4 conclusions. Use this pack as the source for every requested artifact.
6. Generate the final downloadable artifact directly in the registered output directory (`ASKDATA_OUTPUT_DIR` for `askdata.python`, `presentation.deck` for PPT/PPTX) and rely on the AskOne artifact card for download or preview. For Python charts/files, use `os.environ["ASKDATA_OUTPUT_DIR"]` and `os.path.join` to build the final output path; do not save final Word/Excel/image/PDF files under `/tmp` or the session workspace and then move them with shell, developer tools, or `shutil`. Do not put `![...](local-file.png)` in the final answer.
7. For generated charts, do not call `read_image`, vision tools, or multimodal image understanding to verify the chart unless the user explicitly asks to interpret an existing image. The verified data and registered artifact are the evidence; summarize the chart from the query result and artifact metadata.
   Avoid process narration in the final answer, such as field confirmation, sample-query narration, script execution, or chart-generation status. The user should see the artifact outcome and meaning, while progress details stay in the execution trace.
8. If the task is only to parse/read/OCR an uploaded file, answer with the extracted content and do not generate an artifact card for a copy of the uploaded file.

## Chart Capability Boundaries

There are three different meanings of "chart" or "image":

1. Structured data chart: use verified SQL/query results and return the chart semantics, series, axis, filters, and result basis. This does not require a multimodal model.
2. Python-generated chart artifact: when the user asks for a chart image/file, use `askdata.python`, write the final file directly to `ASKDATA_OUTPUT_DIR`, and rely on the registered artifact card for preview/download. Summarize the chart from the query result and artifact metadata.
3. Image understanding: only when the user asks to inspect, read, OCR, or interpret an existing image should the task use OCR or multimodal image understanding. Do not use image understanding merely to verify a chart that AskOne generated from data.

Candlestick/OHLC charts: when the user explicitly asks for K-line, candlestick, or OHLC charts, verify date/open/high/low/close fields and use a stable matplotlib implementation; these charts do not require optional packages such as mplfinance. If several chart implementations are reasonable for the same user wording, ask one concise confirmation question before generating the chart. If Python chart generation fails, read the error, fix the script once, and retry before saying the chart tool is unavailable.

## Possibility Questions Are Not Artifact Requests

When the user asks "can this table be charted", "can this data make a report", "is PPT possible", "what chart is suitable", or equivalent Chinese possibility questions, do not generate the chart yet and do not create a file. These are exploration requests, not artifact requests.

Answer briefly with the most suitable artifact directions. For charts, offer at most three chart options and ask the user to choose before using Python, chart, deck, Excel, Word, or file tools. If the user chooses one option later, then verify the data and generate only that selected artifact.
