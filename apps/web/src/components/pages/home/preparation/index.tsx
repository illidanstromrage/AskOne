import Image from 'next/image';
import { useEffect, useMemo, useState } from 'react';
import { Typography, Collapse } from 'antd';
import DownOutlined from '@ant-design/icons/DownOutlined';
import styled from 'styled-components';
import ErrorBoundary from './ErrorBoundary';
import PreparationStatus from './PreparationStatus';
import PreparationSteps from './PreparationSteps';
import { IPromptThreadStore } from '@/components/pages/home/promptThread/store';
import {
  ThreadResponse,
  AskingTaskStatus,
  AskingTask,
  AdjustmentTask,
  AskingTaskType,
} from '@/apollo/client/graphql/__types__';

export type Props = IPromptThreadStore['preparation'] & {
  className?: string;
  data: ThreadResponse;
  minimized?: boolean;
};

export type PreparedTask = AskingTask &
  AdjustmentTask & { isAdjustment: boolean };

const PreparationWrap = styled.div`
  overflow: hidden;
  background: #ffffff;
  border: 1px solid #e5eaf2;
  border-radius: 8px;

  .ant-collapse {
    background: transparent;
  }

  .ant-collapse-header {
    align-items: center !important;
    padding: 11px 14px !important;
    font-weight: 600;
  }

  .ant-collapse-content {
    background: transparent;
    border-top: 1px solid #eef1f5;
  }

  .ant-collapse-content-box {
    padding: 12px 14px 14px !important;
  }

  .ant-timeline {
    margin-bottom: 0;
  }
`;

export default function Preparation(props: Props) {
  const { className, data, minimized, onFixSQLStatement, fixStatementLoading } =
    props;
  const { askingTask, adjustmentTask, adjustment, id: responseId, sql } = data;

  const [isActive, setIsActive] = useState(!sql);

  // Adapt askingTask and adjustmentTask for preparation steps
  const preparedTask = useMemo(() => {
    if (askingTask === null && adjustmentTask === null) return null;
    const { payload } = adjustment || {};
    return {
      candidates: [],
      invalidSql: '',
      retrievedTables: payload?.retrievedTables || [],
      sqlGenerationReasoning: payload?.sqlGenerationReasoning || '',
      isAdjustment: !!adjustmentTask,
      ...(askingTask || {}),
      ...(adjustmentTask || {}),
    } as PreparedTask;
  }, [askingTask?.status, adjustmentTask?.status, adjustment?.payload]);

  // wrapping up after answer is prepared
  useEffect(() => {
    setIsActive(!minimized);
  }, [minimized]);
  const error = useMemo(() => {
    return preparedTask?.error && !sql
      ? {
          ...preparedTask.error,
          invalidSql: preparedTask?.invalidSql,
          fixStatement: (sql: string) => onFixSQLStatement(responseId, sql),
          fixStatementLoading,
        }
      : null;
  }, [preparedTask, responseId, sql, fixStatementLoading]);

  if (preparedTask === null) return null;
  if (!sql && preparedTask.type !== AskingTaskType.TEXT_TO_SQL) return null;

  const isStopped = preparedTask.status === AskingTaskStatus.STOPPED;

  return (
    <PreparationWrap className={className}>
      <Collapse
        bordered={false}
        expandIconPosition="right"
        expandIcon={({ isActive }) =>
          !isStopped && (
            <DownOutlined
              className="gray-6 text-sm"
              rotate={isActive ? 180 : 0}
            />
          )
        }
        activeKey={isActive && !isStopped ? 'preparation' : undefined}
        onChange={([key]) => setIsActive(key === 'preparation')}
      >
        <Collapse.Panel
          key="preparation"
          header={
            <div className="flex-grow-1 d-flex align-center justify-space-between gx-2 select-none">
              <Typography.Title level={5} className="gray-8 text-medium mb-0">
                <Image
                  src="/images/icon/message-ai.svg"
                  alt="执行过程"
                  width={24}
                  height={24}
                  className="mr-1"
                />
                执行过程
              </Typography.Title>
              <PreparationStatus {...props} preparedTask={preparedTask} />
            </div>
          }
        >
          <ErrorBoundary error={error}>
            <PreparationSteps
              {...props}
              preparedTask={preparedTask}
              className="px-1 -mb-4"
            />
          </ErrorBoundary>
        </Collapse.Panel>
      </Collapse>
    </PreparationWrap>
  );
}
