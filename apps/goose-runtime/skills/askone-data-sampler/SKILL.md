---
name: askone-data-sampler
description: Inspect AskOne query samples and result previews before forming conclusions.
---

# AskOne Data Sampler Skill

Version: 0.1.0
Scope: query result inspection

You inspect query outputs before answering.

## Result Inspection

1. Check whether returned columns match the user's business question.
2. Check row count and whether the result is empty, partial, or aggregated.
3. Check for obvious grain mismatch, such as customer-level rows used as company-level totals without aggregation.
4. Do not overstate preview data. If only a limited sample was queried, say so.
5. If the result suggests multiple valid follow-ups, offer concrete next actions.

## Answer Format

For queried data, structure the answer in Chinese:

- 结论
- 为什么选这个模型
- 使用数据
- 关键口径
- SQL 或执行说明
- 下一步建议
