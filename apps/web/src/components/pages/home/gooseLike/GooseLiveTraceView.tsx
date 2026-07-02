import styled from 'styled-components';
import type {
  AskPlusGooseLiveTrace,
  AskPlusGooseTraceStatus,
  AskPlusGooseTraceTool,
} from '@/utils/askPlusGooseLiveTrace';

const GooseLiveTraceBlock = styled.div`
  display: grid;
  gap: 10px;
  width: 100%;
  color: #3f434b;
  font-size: 13px;
  line-height: 1.55;
`;

const GoosePromptEcho = styled.div`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  color: #3f434b;
  font-weight: 600;
`;

const GoosePromptPrefix = styled.span`
  color: #c0354a;
  font-size: 15px;
  line-height: 20px;
`;

const GoosePromptText = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

const GooseStatusLine = styled.div`
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  color: #5a6d84;
`;

const GooseSpinner = styled.span`
  display: inline-flex;
  width: 16px;
  color: #c0354a;
  font-size: 15px;
  animation: goose-live-spinner 0.9s steps(4, end) infinite;

  @keyframes goose-live-spinner {
    0% {
      transform: rotate(0deg);
    }
    100% {
      transform: rotate(360deg);
    }
  }
`;

const GooseTerminalMark = styled.span<{ $status: AskPlusGooseTraceStatus }>`
  width: 8px;
  height: 8px;
  flex: 0 0 auto;
  background: ${(props) =>
    props.$status === 'failed'
      ? '#c0354a'
      : props.$status === 'completed'
        ? '#3a7d7b'
        : props.$status === 'pending'
          ? '#aeb7c2'
          : '#c4883a'};
  border-radius: 999px;
  box-shadow: 0 0 0 4px
    ${(props) =>
      props.$status === 'failed'
        ? 'rgba(192, 53, 74, 0.12)'
        : props.$status === 'completed'
          ? 'rgba(58, 125, 123, 0.12)'
          : props.$status === 'pending'
            ? 'rgba(174, 183, 194, 0.14)'
            : 'rgba(196, 136, 58, 0.14)'};
`;

const GooseStatusText = styled.span`
  min-width: 0;
  color: #5a6d84;
  font-style: italic;
  overflow-wrap: anywhere;
`;

const GooseStatusTime = styled.span`
  color: #98a4b3;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
`;

const GooseMetricRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const GooseMetric = styled.span`
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  color: #5a6d84;
  background: #f4f6f7;
  border: 1px solid #e3e6ea;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
`;

const GooseToolList = styled.div`
  display: grid;
  gap: 8px;
`;

const GooseToolCard = styled.div<{ $status: AskPlusGooseTraceStatus }>`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 8px 10px;
  color: #3f434b;
  background: #fff;
  border: 1px solid
    ${(props) =>
      props.$status === 'failed'
        ? '#f2b8b5'
        : props.$status === 'completed'
          ? '#dce8d4'
          : props.$status === 'pending'
            ? '#e3e6ea'
            : '#e2d1b5'};
  border-radius: 8px;
`;

const GooseToolStatusDot = styled.span<{
  $status: AskPlusGooseTraceStatus;
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  color: ${(props) =>
    props.$status === 'failed'
      ? '#c0354a'
      : props.$status === 'completed'
        ? '#3a7d7b'
        : props.$status === 'pending'
          ? '#8a94a3'
          : '#c4883a'};
  font-size: 14px;
  line-height: 16px;
`;

const GooseToolBody = styled.div`
  min-width: 0;
`;

const GooseToolTitle = styled.div`
  min-width: 0;
  overflow: hidden;
  color: #3f434b;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const GooseToolDetail = styled.div`
  margin-top: 1px;
  overflow: hidden;
  color: #7a828d;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const GooseToolMeta = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: #8a94a3;
  font-size: 11px;
  white-space: nowrap;
`;

const GooseEventList = styled.div`
  display: grid;
  gap: 5px;
`;

const GooseEventRow = styled.div`
  display: grid;
  grid-template-columns: 62px 10px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  color: #5a6d84;
  font-size: 12px;
`;

const GooseEventTime = styled.span`
  color: #98a4b3;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum';
  text-align: right;
  white-space: nowrap;
`;

const GooseEventMark = styled.span<{ $status?: AskPlusGooseTraceStatus }>`
  width: 6px;
  height: 6px;
  margin-top: 7px;
  background: ${(props) =>
    props.$status === 'failed'
      ? '#c0354a'
      : props.$status === 'completed'
        ? '#3a7d7b'
        : props.$status === 'pending'
          ? '#aeb7c2'
          : '#c4883a'};
  border-radius: 999px;
`;

const GooseEventBody = styled.div`
  min-width: 0;
  overflow-wrap: anywhere;
`;

const GooseEventLabel = styled.span`
  color: #4f5d6b;
  font-weight: 560;
`;

const GooseStreamingText = styled.pre`
  max-height: 180px;
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  color: #3f434b;
  white-space: pre-wrap;
  background: #f8fafc;
  border: 1px solid #e3e6ea;
  border-radius: 8px;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.55;
`;

const gooseToolStatusSymbol = (status: AskPlusGooseTraceStatus) => {
  if (status === 'completed') return '●';
  if (status === 'failed') return '×';
  if (status === 'pending') return '○';
  return '◑';
};

const renderGooseLiveTool = (tool: AskPlusGooseTraceTool) => (
  <GooseToolCard key={tool.key} $status={tool.status}>
    <GooseToolStatusDot $status={tool.status}>
      {gooseToolStatusSymbol(tool.status)}
    </GooseToolStatusDot>
    <GooseToolBody>
      <GooseToolTitle>{tool.title}</GooseToolTitle>
      {tool.detail && <GooseToolDetail>{tool.detail}</GooseToolDetail>}
    </GooseToolBody>
    <GooseToolMeta>
      <span>{tool.kind}</span>
      <span>{tool.statusLabel}</span>
      {tool.timeText && <span>{tool.timeText}</span>}
    </GooseToolMeta>
  </GooseToolCard>
);

type GooseLiveTraceViewProps = {
  processing?: boolean;
  status?: AskPlusGooseTraceStatus;
  trace: AskPlusGooseLiveTrace;
};

export default function GooseLiveTraceView({
  processing = true,
  status = 'in_progress',
  trace,
}: GooseLiveTraceViewProps) {
  if (!trace.visible) return null;

  return (
    <GooseLiveTraceBlock>
      {trace.question && (
        <GoosePromptEcho>
          <GoosePromptPrefix>❯</GoosePromptPrefix>
          <GoosePromptText>{trace.question}</GoosePromptText>
        </GoosePromptEcho>
      )}
      <GooseStatusLine>
        {processing ? (
          <GooseSpinner>◐</GooseSpinner>
        ) : (
          <GooseTerminalMark $status={status} />
        )}
        <GooseStatusText>{trace.statusText}</GooseStatusText>
        {trace.statusTimeText && (
          <GooseStatusTime>{trace.statusTimeText}</GooseStatusTime>
        )}
      </GooseStatusLine>
      {!!trace.metrics.length && (
        <GooseMetricRow>
          {trace.metrics.map((metric) => (
            <GooseMetric key={metric}>{metric}</GooseMetric>
          ))}
        </GooseMetricRow>
      )}
      {!!trace.tools.length && (
        <GooseToolList>{trace.tools.map(renderGooseLiveTool)}</GooseToolList>
      )}
      {trace.textPreview && (
        <GooseStreamingText>{trace.textPreview}</GooseStreamingText>
      )}
      {!!trace.events.length && (
        <GooseEventList>
          {trace.events.map((event) => (
            <GooseEventRow key={event.key}>
              <GooseEventTime>{event.timeText || '-'}</GooseEventTime>
              <GooseEventMark $status={event.status} />
              <GooseEventBody>
                <GooseEventLabel>{event.label}</GooseEventLabel>
                {event.text ? ` · ${event.text}` : ''}
              </GooseEventBody>
            </GooseEventRow>
          ))}
        </GooseEventList>
      )}
    </GooseLiveTraceBlock>
  );
}
