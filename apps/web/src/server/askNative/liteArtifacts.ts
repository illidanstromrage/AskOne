import { deriveStructuredOutputFromToolCalls } from '@/server/askPlus/structuredOutput';

export type AskNativeLiteArtifactsInput = {
  question: string;
  answer: string;
  toolCalls?: any[];
  trace?: Record<string, any>;
  liveActivity?: Record<string, any>;
};

const extractSqlFromAnswer = (answer: string) => {
  const text = String(answer || '');
  const fenced = text.match(/```sql\s*([\s\S]*?)```/i);
  const candidate = (fenced?.[1] || '').trim();
  if (/^(select|with)\b/i.test(candidate)) return candidate;

  const inline = text.match(/\b(select|with)\b[\s\S]*?(?:;|\n\n|$)/i)?.[0];
  return inline?.trim() || null;
};

export const buildAskNativeLiteArtifacts = ({
  question,
  answer,
  toolCalls = [],
  trace = {},
  liveActivity,
}: AskNativeLiteArtifactsInput) => {
  const structuredOutput = deriveStructuredOutputFromToolCalls(toolCalls, {
    intentText: `${question}\n${answer}`,
  });
  const sql = structuredOutput.sql || extractSqlFromAnswer(answer);
  return {
    mode: 'askLite',
    runtimeMode: 'native_goose_acp',
    status: 'FINISHED',
    question,
    answer,
    sql,
    sqlResult: structuredOutput.sqlResult,
    chartSchema: structuredOutput.chartSchema,
    chartType: structuredOutput.chartType,
    toolCalls,
    ...(liveActivity ? { liveActivity } : {}),
    trace,
  };
};
