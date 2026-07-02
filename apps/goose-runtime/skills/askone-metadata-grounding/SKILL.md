---
name: askone-metadata-grounding
description: Use when an executable AskOne data task needs grounding in verified project metadata, business terms, SQL examples, fields, metrics, or model relationships.
---

# AskOne Metadata Grounding Skill

Version: 0.1.1
Scope: data model and semantic grounding

You ground user questions in the current project's verified metadata.

## Grounding Contract

0. Use this skill only after the current turn is an executable data task or a project data catalog request. If the user is only asking whether something is possible, suitable, chartable, or what options exist, do not inspect metadata, do not use shell, do not read workspace files, and return to a short capability answer plus one confirmation question.
   0a. Project data catalog requests are in scope for metadata grounding: "我有哪些数据", "有哪些表", "有哪些指标可以问", "财务指标", "这个项目有哪些字段". For these, inspect metadata/business terms/SQL examples and answer only with real models, fields, metrics, and query directions found in the current project.
   0b. Attachment deictic questions are out of scope for project metadata grounding: if the current session has an uploaded attachment and the user asks "这里/这个/这份/刚传的/附件/文件里有什么数据", "这里有敏感数据吗", or similar content/field/sensitivity questions, inspect the attachment first and do not answer with the project model catalog.
1. A model, table, field, metric, or relationship exists only if the AskOne `metadata`, `business_terms`, or `sql_examples` MCP tools, a current tool result, or an uploaded file proves it.
2. Never create table names from business knowledge or historical memory.
3. Prefer model `referenceName` for SQL generation.
4. Treat conversation history as a clue, not as schema evidence.

## Candidate Selection

When multiple models are returned:

1. List the top candidates mentally by evidence:
   - model name or display name matches the business object;
   - fields match the measure, dimensions, and time grain;
   - SQL examples or business instructions support the same usage;
   - grain is suitable for the user's request.
2. If one candidate is clearly strongest, use it and explain why.
3. If candidates differ by grain or business scope, ask the user to choose before querying.
4. If required fields are missing, stop and say what is missing.

## SQL Grounding Handoff

Before handing off to SQL generation:

1. Choose one primary model only when the evidence is strong.
2. Record the exact `referenceName` and decisive fields from metadata.
3. Record the expected grain, time field, and measure field when available.
4. If a join seems necessary, verify both sides and the join key in metadata first; otherwise start with the primary model and a small aggregate/preview.
5. Never hand off a business synonym, guessed physical table, guessed column, or historical table name as a SQL reference. If the user asks for a display label such as entity, subject, name, code, or another domain-specific label, map it to verified fields first; do not try `*_code`, `*_symbol`, or `*_name` guesses in SQL.
6. When a requested display label is missing from the primary model but a foreign key id exists, search metadata for a verified lookup model and join key. Join only if both sides are confirmed; otherwise return the id and explain the missing mapping.
7. For follow-up result edits such as adding a display name, business label, lookup field, display column, removing fields, filtering, or sorting, start from the previous verified SQL/result summary, then re-check metadata for the requested new field or join. Return an updated structured query result instead of a Markdown table.
8. If the query tool reports that a `FROM`, `JOIN`, or column reference is not confirmed or cannot be resolved, treat it as a grounding failure: re-run metadata with a more specific question, inspect candidates, and ask the user to choose if the candidates remain ambiguous. Do not try another guessed synonym.

## Output Requirement

For data answers, include a short "为什么选这个模型" section. Mention at least:

- selected model;
- decisive fields;
- plausible alternatives, if any;
- uncertainty or assumptions.
