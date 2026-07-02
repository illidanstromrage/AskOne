const AGGREGATE_FUNCTIONS = [
  'avg',
  'count',
  'max',
  'median',
  'min',
  'percentile_cont',
  'percentile_disc',
  'stddev',
  'stddev_pop',
  'stddev_samp',
  'sum',
  'variance',
  'var_pop',
  'var_samp',
];

export type SqlPersistenceReason =
  | 'successful_business_question'
  | 'exploratory_query'
  | 'missing_sql'
  | 'missing_natural_language_question'
  | 'execution_not_succeeded';

export type SqlPersistenceRecommendation = {
  recommended: boolean;
  reason: SqlPersistenceReason;
  isExploratory: boolean;
  source: 'wren-ai-main-2-sql-classify';
};

const stripCommentsAndQuotedText = (sql: string) => {
  let result = '';
  let quote: string | null = null;
  let blockComment = false;
  let lineComment = false;

  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    const next = sql[index + 1];

    if (lineComment) {
      if (char === '\n') {
        lineComment = false;
        result += '\n';
      } else {
        result += ' ';
      }
      continue;
    }

    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false;
        result += '  ';
        index += 1;
      } else {
        result += char === '\n' ? '\n' : ' ';
      }
      continue;
    }

    if (quote) {
      if (char === quote) {
        if (next === quote && (quote === "'" || quote === '"')) {
          result += '  ';
          index += 1;
          continue;
        }
        quote = null;
      }
      result += char === '\n' ? '\n' : ' ';
      continue;
    }

    if (char === '-' && next === '-') {
      lineComment = true;
      result += '  ';
      index += 1;
      continue;
    }

    if (char === '/' && next === '*') {
      blockComment = true;
      result += '  ';
      index += 1;
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      quote = char;
      result += ' ';
      continue;
    }

    result += char;
  }

  return result;
};

const splitSqlStatements = (sql: string) =>
  sql
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);

const readTopLevelTokens = (sql: string) => {
  const tokens: string[] = [];
  let depth = 0;
  let index = 0;

  while (index < sql.length) {
    const char = sql[index];

    if (char === '(') {
      depth += 1;
      index += 1;
      continue;
    }
    if (char === ')') {
      depth = Math.max(0, depth - 1);
      index += 1;
      continue;
    }

    if (depth === 0 && /[A-Za-z_]/.test(char)) {
      let end = index + 1;
      while (end < sql.length && /[A-Za-z0-9_$]/.test(sql[end])) {
        end += 1;
      }
      tokens.push(sql.slice(index, end).toLowerCase());
      index = end;
      continue;
    }

    index += 1;
  }

  return tokens;
};

const hasAggregateFunction = (sql: string) => {
  const pattern = new RegExp(
    `\\b(${AGGREGATE_FUNCTIONS.join('|')})\\s*\\(`,
    'i',
  );
  return pattern.test(sql);
};

export const isExploratorySql = (sql?: string | null) => {
  if (!sql || !sql.trim()) return false;

  const normalized = stripCommentsAndQuotedText(sql);
  const statements = splitSqlStatements(normalized);
  if (statements.length !== 1) return false;

  const statement = statements[0];
  const topLevelTokens = readTopLevelTokens(statement);
  if (topLevelTokens[0] !== 'select') return false;
  if (topLevelTokens.includes('with')) return false;
  if (topLevelTokens.includes('where')) return false;
  if (topLevelTokens.includes('group')) return false;
  if (topLevelTokens.includes('having')) return false;
  if (hasAggregateFunction(statement)) return false;

  return true;
};

export const recommendSqlPersistence = ({
  sql,
  question,
  status,
}: {
  sql?: string | null;
  question?: string | null;
  status?: string | null;
}): SqlPersistenceRecommendation => {
  const isExploratory = isExploratorySql(sql);
  const base = {
    isExploratory,
    source: 'wren-ai-main-2-sql-classify' as const,
  };

  if (status !== 'SUCCEEDED') {
    return {
      ...base,
      recommended: false,
      reason: 'execution_not_succeeded',
    };
  }

  if (!question?.trim()) {
    return {
      ...base,
      recommended: false,
      reason: 'missing_natural_language_question',
    };
  }

  if (!sql?.trim()) {
    return {
      ...base,
      recommended: false,
      reason: 'missing_sql',
    };
  }

  if (isExploratory) {
    return {
      ...base,
      recommended: false,
      reason: 'exploratory_query',
    };
  }

  return {
    ...base,
    recommended: true,
    reason: 'successful_business_question',
  };
};
