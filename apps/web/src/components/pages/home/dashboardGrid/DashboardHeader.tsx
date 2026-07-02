import { Button, Input, Tooltip, message } from 'antd';
import styled from 'styled-components';
import { MoreIcon } from '@/utils/icons';
import { MORE_ACTION } from '@/utils/enum';
import { getCompactTime } from '@/utils/time';
import { DashboardDropdown } from '@/components/diagram/CustomDropdown';
import EditOutlined from '@ant-design/icons/EditOutlined';
import PlusOutlined from '@ant-design/icons/PlusOutlined';
import CheckOutlined from '@ant-design/icons/CheckOutlined';
import CloseOutlined from '@ant-design/icons/CloseOutlined';
import { useEffect, useState } from 'react';
import {
  Schedule,
  getScheduleText,
} from '@/components/pages/home/dashboardGrid/CacheSettingsDrawer';

interface Props {
  isSupportCached: boolean;
  nextScheduleTime?: string;
  schedule?: Schedule;
  title?: string;
  onCacheSettings?: () => void;
  onRefreshAll?: () => void;
  onRenameDashboard?: (name: string) => Promise<void> | void;
  onCreateDashboard?: () => Promise<void> | void;
}

const StyledHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 49px;
  padding: 8px 16px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fbff 100%);
  border-bottom: 1px solid var(--portal-border);
`;

const TitleBlock = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;

  .dashboard-title {
    max-width: 380px;
    overflow: hidden;
    color: var(--portal-ink);
    font-size: 16px;
    font-weight: 650;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

export default function DashboardHeader(props: Props) {
  const {
    isSupportCached,
    nextScheduleTime,
    schedule,
    title,
    onCacheSettings,
    onRefreshAll,
    onRenameDashboard,
    onCreateDashboard,
  } = props;
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title || '');

  useEffect(() => {
    if (!editing) setDraftTitle(title || '');
  }, [editing, title]);

  const scheduleTime = getScheduleText(schedule);

  const onMoreClick = async (action: MORE_ACTION) => {
    if (action === MORE_ACTION.CACHE_SETTINGS) {
      onCacheSettings?.();
    } else if (action === MORE_ACTION.REFRESH) {
      onRefreshAll?.();
    }
  };

  const submitTitle = async () => {
    const name = draftTitle.trim();
    if (!name) {
      message.warning('请输入看板标题');
      return;
    }
    await onRenameDashboard?.(name);
    setEditing(false);
  };

  return (
    <StyledHeader>
      <TitleBlock>
        {editing ? (
          <Input.Group compact>
            <Input
              style={{ width: 280 }}
              value={draftTitle}
              onChange={(event) => setDraftTitle(event.target.value)}
              onPressEnter={submitTitle}
              autoFocus
            />
            <Button icon={<CheckOutlined />} onClick={submitTitle} />
            <Button
              icon={<CloseOutlined />}
              onClick={() => {
                setDraftTitle(title || '');
                setEditing(false);
              }}
            />
          </Input.Group>
        ) : (
          <>
            <span className="dashboard-title" title={title}>
              {title || '运营看板'}
            </span>
            <Tooltip title="编辑看板标题">
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                onClick={() => {
                  setDraftTitle(title || '');
                  setEditing(true);
                }}
              />
            </Tooltip>
            <Tooltip title="新增运营看板">
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                onClick={() => onCreateDashboard?.()}
              />
            </Tooltip>
          </>
        )}
      </TitleBlock>
      <div className="d-flex align-center gx-2">
        {schedule && (
          <div className="d-flex align-center gray-6 gx-2">
            {isSupportCached && (
              <>
                {nextScheduleTime ? (
                  <Tooltip
                    placement="bottom"
                    title={
                      <>
                        <div>
                          <span className="gray-6">下次刷新：</span>
                          {getCompactTime(nextScheduleTime)}
                        </div>
                        {schedule.cron && (
                          <div>
                            <span className="gray-6">Cron 表达式：</span>
                            {schedule.cron}
                          </div>
                        )}
                      </>
                    }
                  >
                    <span className="cursor-pointer">{scheduleTime}</span>
                  </Tooltip>
                ) : (
                  scheduleTime
                )}
              </>
            )}
            <DashboardDropdown
              onMoreClick={onMoreClick}
              isSupportCached={isSupportCached}
            >
              <Button type="text" icon={<MoreIcon className="gray-8" />} />
            </DashboardDropdown>
          </div>
        )}
      </div>
    </StyledHeader>
  );
}
