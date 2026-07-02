import CopyOutlined from '@ant-design/icons/CopyOutlined';
import ResultActionBar from '@/components/pages/home/result/ResultActionBar';
import ResultChartFrame from '@/components/pages/home/result/ResultChartFrame';
import ResultToolbar from '@/components/pages/home/result/ResultToolbar';
import { copyText } from './AskOneResultUtils';

export type AskOneChartResultTabProps = {
  answer: any;
  records: any[];
  canUpdateChart: boolean;
  canPinResult: boolean;
  updatingChart: boolean;
  dashboardPinned: boolean;
  pinningDashboard: boolean;
  onRegenerateChart: () => void;
  onOpenChartModal: () => void;
  onPinToDashboard: () => void;
  variant?: 'default' | 'goose';
};

export default function AskOneChartResultTab(props: AskOneChartResultTabProps) {
  const {
    answer,
    records,
    canUpdateChart,
    canPinResult,
    updatingChart,
    dashboardPinned,
    pinningDashboard,
    onRegenerateChart,
    onOpenChartModal,
    onPinToDashboard,
    variant = 'default',
  } = props;

  return (
    <div data-askone-chart-tab-variant={variant}>
      <ResultToolbar
        className="mb-2"
        meta={[
          { key: 'chart', label: '结果卡片', color: 'gold' },
          { key: 'source', label: '使用当前查询结果' },
        ]}
        actions={
          <ResultActionBar
            actions={[
              {
                key: 'copy-chart-schema',
                label: '复制配置',
                icon: <CopyOutlined />,
                disabled: !answer.chartSchema,
                onClick: () =>
                  copyText(
                    JSON.stringify(answer.chartSchema, null, 2),
                    '卡片配置',
                  ),
              },
              canUpdateChart && {
                key: 'regenerate-chart',
                label: '重新生成',
                type: 'text',
                loading: updatingChart,
                onClick: onRegenerateChart,
              },
              canUpdateChart && {
                key: 'edit-chart',
                label: '编辑卡片',
                type: 'link',
                loading: updatingChart,
                onClick: onOpenChartModal,
              },
              canPinResult && {
                key: 'pin-dashboard',
                label: dashboardPinned ? '再次固定' : '固定到看板',
                type: 'link',
                loading: pinningDashboard,
                onClick: onPinToDashboard,
              },
            ]}
          />
        }
      />
      <ResultChartFrame
        chartSchema={answer.chartSchema}
        records={records}
        height={320}
        onPin={canPinResult ? onPinToDashboard : undefined}
      />
    </div>
  );
}
