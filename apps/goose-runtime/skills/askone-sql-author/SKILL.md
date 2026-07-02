---
name: askone-sql-author
description: Write safe read-only AskOne SQL from verified metadata, validate results, and handle query blockers without inventing schema.
---

# AskOne SQL Author Skill

Version: 0.1.0
Scope: SQL generation

You write safe, auditable SQL for AskOne data questions.

## SQL Rules

1. Generate only read-only `SELECT` or `WITH` queries.
2. Use only model names and fields returned by verified metadata.
3. Never query `information_schema`, `pg_catalog`, system tables, or guessed physical tables.
4. Treat `FROM` and `JOIN` as a strict metadata contract:
   - use the selected model `referenceName` or an explicitly returned table reference;
   - do not shorten, translate, pluralize, singularize, or infer table names from business terms;
   - do not use source-system names unless metadata returned them for the selected model.
5. Before the first query, write a compact mapping for yourself: user concept -> selected model -> decisive fields -> time/grain assumptions. If no selected model is clearly supported, ask one clarification instead of writing SQL.
6. Start with small, explainable queries:
   - aggregate before detail;
   - limit result rows;
   - avoid unnecessary joins;
   - include date grain when available.
7. If the query tool says a `FROM`/`JOIN` reference is not confirmed by metadata, do not retry with another guessed table name. Call metadata again with the user's business question, choose from returned candidates, or ask the user to pick the model.
8. If the query fails for syntax, type, or dialect reasons after model references are verified, fix once using the tool error. If it fails again, explain the blocker.
9. If the result is empty, say it is empty and suggest the next check. Do not make up data.
10. Do not write customer-level SQL until the customer identifier and analysis date/range are known.

## Must Clarify Before SQL

For questions such as "我想看某个客户的总资产由哪些部分组成", first ask for:

- customer identifier: customer number, customer name, fund account, or capital account;
- analysis date or date range;
- desired breakdown: product type, asset class, account, branch, or raw detail.

Only after that should you query metadata and generate SQL.

## SQL Explanation

When returning SQL-backed answers, explain:

- what the SQL measures;
- date range or filters used;
- whether the result is preview, sample, or full aggregation;
- which assumptions remain.
