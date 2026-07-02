import { createCodeBlock, BaseProps, CodeToken } from './BaseCodeBlock';

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b|\b(?:true|false|null)\b|[{}\[\]:,])/gi;

const classifyJsonToken = (value: string, isProperty = false): string => {
  if (/^"/.test(value) && isProperty) return 'variable.property';
  if (/^"/.test(value)) return 'string';
  if (/^-?\d/.test(value)) return 'constant.numeric';
  if (/^(true|false|null)$/i.test(value)) return 'constant.language';
  return 'punctuation.operator';
};

const tokenizeJsonLine = (line: string): CodeToken[] => {
  const tokens: CodeToken[] = [];
  let cursor = 0;
  line.replace(JSON_TOKEN_RE, (match: string, offset: number) => {
    if (offset > cursor) {
      tokens.push({ type: 'text', value: line.slice(cursor, offset) });
    }
    const nextText = line.slice(offset + match.length);
    tokens.push({
      type: classifyJsonToken(match, nextText.trimStart().startsWith(':')),
      value: match,
    });
    cursor = offset + match.length;
    return match;
  });
  if (cursor < line.length) {
    tokens.push({ type: 'text', value: line.slice(cursor) });
  }
  return tokens.length ? tokens : [{ type: 'text', value: line }];
};

const BaseJsonCodeBlock = createCodeBlock(tokenizeJsonLine);

const JsonCodeBlock = (props: BaseProps) => {
  const { code, ...rest } = props;
  let formattedJson;
  try {
    formattedJson =
      typeof code === 'string' ? code : JSON.stringify(code, null, 2);
  } catch {
    console.warn('Failed to format JSON', code);
    formattedJson = code;
  }

  return <BaseJsonCodeBlock code={formattedJson} {...rest} />;
};

export default JsonCodeBlock;
