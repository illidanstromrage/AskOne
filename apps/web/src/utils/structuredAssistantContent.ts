import { sanitizeVisibleAssistantContent } from '@/utils/visibleAssistantContent';

const hasStructuredArtifacts = (artifacts: any) =>
  Boolean(
    artifacts?.sql ||
      artifacts?.sqlResult?.data ||
      artifacts?.sqlResultError ||
      artifacts?.chartSchema,
  );

const stripMarkdownTables = (content: string) => {
  const lines = content.split('\n');
  const result: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const next = lines[index + 1] || '';
    const isTableStart =
      line.includes('|') && /^\s*\|?\s*:?-{3,}:?\s*\|/.test(next);
    if (!isTableStart) {
      result.push(line);
      continue;
    }
    index += 1;
    while (index + 1 < lines.length && lines[index + 1].includes('|')) {
      index += 1;
    }
  }
  return result.join('\n');
};

const SQL_SECTION_TITLE_RE = /^\s*(?:#{1,6}\s*)?(?:查询\s*)?SQL\s*[:：]?\s*$/i;
const SQL_START_RE =
  /^\s*(?:select|with|insert|update|delete|create|alter|drop|merge|explain)\b/i;
const SQL_COMMENT_RE = /^\s*(?:--|\/\*|\*)/;
const SQL_CLAUSE_RE =
  /^\s*(?:select|with|from|where|join|left\s+join|right\s+join|inner\s+join|full\s+join|cross\s+join|on|group\s+by|order\s+by|having|limit|offset|union|intersect|except|and|or|case|when|then|else|end|as|over|partition\s+by)\b/i;
const SQL_IDENTIFIER_EXPR_RE =
  /^\s*(?:[`"][^`"]+[`"]|[a-z_][\w$]*(?:\.[a-z_][\w$]*)?)[\w\s.`"(),*+\-/%<>=]*,?\s*$/i;

const getNextNonBlankLineIndex = (lines: string[], startIndex: number) => {
  for (let index = startIndex; index < lines.length; index += 1) {
    if (lines[index].trim()) return index;
  }
  return -1;
};

const isSqlStartLine = (line: string) => SQL_START_RE.test(line);

const isSqlContinuationLine = (line: string) =>
  SQL_COMMENT_RE.test(line) ||
  SQL_CLAUSE_RE.test(line) ||
  SQL_IDENTIFIER_EXPR_RE.test(line) ||
  /^\s*[(),]\s*$/.test(line);

const shouldContinueSqlAfterBlank = (
  lines: string[],
  startIndex: number,
  seenSqlStart: boolean,
) => {
  const nextIndex = getNextNonBlankLineIndex(lines, startIndex);
  if (nextIndex < 0) return false;
  const nextLine = lines[nextIndex];
  return seenSqlStart
    ? isSqlContinuationLine(nextLine)
    : SQL_COMMENT_RE.test(nextLine) || isSqlStartLine(nextLine);
};

const findUnfencedSqlSectionEnd = (lines: string[], startIndex: number) => {
  let seenSqlStart = false;
  let index = startIndex;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      if (!shouldContinueSqlAfterBlank(lines, index + 1, seenSqlStart)) break;
      index += 1;
      continue;
    }
    if (!seenSqlStart && SQL_COMMENT_RE.test(line)) {
      index += 1;
      continue;
    }
    if (!seenSqlStart && isSqlStartLine(line)) {
      seenSqlStart = true;
      index += 1;
      continue;
    }
    if (seenSqlStart && isSqlContinuationLine(line)) {
      index += 1;
      continue;
    }
    break;
  }
  return seenSqlStart ? index : startIndex;
};

const stripUnfencedSqlSections = (content: string) => {
  const lines = content.split('\n');
  const result: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!SQL_SECTION_TITLE_RE.test(line)) {
      result.push(line);
      continue;
    }
    const endIndex = findUnfencedSqlSectionEnd(lines, index + 1);
    if (endIndex === index + 1) {
      result.push(line);
      continue;
    }
    index = endIndex - 1;
  }
  return result.join('\n');
};

const stripSqlEchoes = (content: string) =>
  stripUnfencedSqlSections(
    content
      .replace(
        /(^|\n)\s*(?:#{1,6}\s*)?(?:查询\s*)?SQL\s*[:：]?\s*\n```(?:sql)?[\s\S]*?```/gi,
        '\n',
      )
      .replace(/```(?:sql)?\s*(?:select|with)\b[\s\S]*?```/gi, ''),
  );

const STRUCTURED_ECHO_INTRO_LINE_RE =
  /^\s*(?:(?:前\s*\d+\s*条|查询|预览|样例)?\s*(?:数据|结果|记录|明细|表格)|以下(?:是|为)?.{0,12}(?:数据|结果|记录|明细|表格))(?:如下|如下所示|预览如下)?[：:]\s*$/gim;

const isPlainObject = (value: any): value is Record<string, any> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const isStructuredResultCardObject = (value: any) => {
  if (!isPlainObject(value)) return false;
  const type = String(value.type || value.kind || '').toLowerCase();
  return Boolean(
    type === 'result_card' ||
      type === 'chart' ||
      value.chartSchema ||
      value.chart_schema ||
      value.vegaSpec ||
      value.vega_spec ||
      (value.data &&
        (value.xAxis || value.x_axis) &&
        (value.yAxis || value.y_axis)),
  );
};

const parseJsonObject = (value: string) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

export const extractStructuredResultCardObjects = (content: string) => {
  const text = String(content || '');
  const items: any[] = [];
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf('{', index);
    if (start < 0) break;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let cursor = start; cursor < text.length; cursor += 1) {
      const char = text[cursor];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }
      if (char === '"') {
        inString = true;
        continue;
      }
      if (char === '{') depth += 1;
      if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }
    if (end < 0) break;
    const candidate = text.slice(start, end + 1);
    const parsed = parseJsonObject(candidate);
    if (isStructuredResultCardObject(parsed)) items.push(parsed);
    index = end + 1;
  }
  return items;
};

const stripStructuredResultJsonObjects = (content: string) => {
  const text = String(content || '');
  let output = '';
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf('{', index);
    if (start < 0) {
      output += text.slice(index);
      break;
    }
    output += text.slice(index, start);
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let cursor = start; cursor < text.length; cursor += 1) {
      const char = text[cursor];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }
      if (char === '"') {
        inString = true;
        continue;
      }
      if (char === '{') depth += 1;
      if (char === '}') {
        depth -= 1;
        if (depth === 0) {
          end = cursor;
          break;
        }
      }
    }
    if (end < 0) {
      output += text.slice(start);
      break;
    }
    const candidate = text.slice(start, end + 1);
    const parsed = parseJsonObject(candidate);
    if (isStructuredResultCardObject(parsed)) {
      output += '\n';
    } else {
      output += candidate;
    }
    index = end + 1;
  }
  return output;
};

const stripStructuredResultJsonEchoes = (content: string) =>
  stripStructuredResultJsonObjects(
    content.replace(/```(?:json)?\s*([\s\S]*?)```/gi, (block, body) => {
      const parsed = parseJsonObject(String(body || '').trim());
      return isStructuredResultCardObject(parsed) ? '\n' : block;
    }),
  )
    .replace(/^\s*(?:结果组件|Result\s*Card|Chart\s*Schema)\s*[:：]\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n');

export const sanitizeStructuredAssistantContent = (
  answer: string,
  artifacts: any = {},
) => {
  const visible = sanitizeVisibleAssistantContent(
    stripStructuredResultJsonEchoes(answer),
  );
  if (!hasStructuredArtifacts(artifacts)) return visible;
  return sanitizeVisibleAssistantContent(
    stripMarkdownTables(stripSqlEchoes(visible)).replace(
      STRUCTURED_ECHO_INTRO_LINE_RE,
      '',
    ),
  );
};
