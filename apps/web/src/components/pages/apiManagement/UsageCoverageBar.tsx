import styled from 'styled-components';
import { getAnalyticsProgressPercent } from './usageAnalyticsViewModel';

export default function UsageCoverageBar({
  percent,
  className,
}: {
  percent: any;
  className?: string;
}) {
  return (
    <BarTrack className={className}>
      <span style={{ width: `${getAnalyticsProgressPercent(percent)}%` }} />
    </BarTrack>
  );
}

const BarTrack = styled.div`
  height: 6px;
  overflow: hidden;
  background: #eef2f7;
  border-radius: 999px;

  span {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, #1677ff, #13a8a8);
    border-radius: inherit;
  }
`;
