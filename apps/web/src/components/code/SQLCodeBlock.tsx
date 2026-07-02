import { createCodeBlock, BaseProps, CodeToken } from './BaseCodeBlock';

const SQL_TOKEN_RE =
  /(--.*$|'(?:''|[^'])*'|"(?:\\"|[^"])*"|\b(?:select|with|from|where|join|inner|left|right|full|outer|on|group|by|order|having|limit|offset|as|and|or|not|null|is|in|between|case|when|then|else|end|distinct|union|all|count|sum|avg|min|max|over|partition)\b|\b\d+(?:\.\d+)?\b|[(),.;*=<>+\-/])/gi;

const classifySqlToken = (value: string): string => {
  if (value.startsWith('--')) return 'comment';
  if (value.startsWith("'") || value.startsWith('"')) return 'string';
  if (/^\d/.test(value)) return 'constant.numeric';
  if (/^[(),.;*=<>+\-/]$/.test(value)) return 'punctuation.operator';
  return 'keyword';
};

const tokenizeSqlLine = (line: string): CodeToken[] => {
  const tokens: CodeToken[] = [];
  let cursor = 0;
  line.replace(
    SQL_TOKEN_RE,
    (match: string, _capture: string, offset: number) => {
      if (offset > cursor) {
        tokens.push({ type: 'text', value: line.slice(cursor, offset) });
      }
      tokens.push({ type: classifySqlToken(match), value: match });
      cursor = offset + match.length;
      return match;
    },
  );
  if (cursor < line.length) {
    tokens.push({ type: 'text', value: line.slice(cursor) });
  }
  return tokens.length ? tokens : [{ type: 'text', value: line }];
};

const BaseSQLCodeBlock = createCodeBlock(tokenizeSqlLine);

const SQLCodeBlock = (props: BaseProps) => {
  return <BaseSQLCodeBlock {...props} />;
};

export default SQLCodeBlock;
