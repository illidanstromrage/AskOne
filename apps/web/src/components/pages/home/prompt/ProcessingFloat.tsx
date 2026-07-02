import { useState } from 'react';
import { Button } from 'antd';
import StopOutlined from '@ant-design/icons/StopOutlined';
import styled from 'styled-components';
import { attachLoading } from '@/utils/helper';

const ProcessingFloat = styled.div`
  position: absolute;
  bottom: calc(100% + 12px);
  left: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  min-width: 260px;
  max-width: min(420px, calc(100vw - 32px));
  padding: 10px 14px;
  color: #1f2937;
  background: #fff;
  border: 1px solid #e5eaf2;
  border-radius: 8px;
  box-shadow: none;
  transform: translateX(-50%);
  animation: askone-processing-float-in 0.18s ease-out;

  .askone-processing-label {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    font-size: 13px;
    font-weight: 600;
    color: #1f2937;
    white-space: nowrap;
  }

  .askone-processing-dot {
    display: inline-block;
    flex: 0 0 auto;
    width: 7px;
    height: 7px;
    margin-right: 8px;
    background: #91cb80;
    border-radius: 50%;
    box-shadow: 0 0 0 4px rgba(145, 203, 128, 0.14);
    animation: askone-processing-pulse 1.5s ease-in-out infinite;
  }

  .askone-stop-action.ant-btn-text {
    color: #d14343 !important;
    background: #fff8f8 !important;
    border: 1px solid rgba(209, 67, 67, 0.18) !important;
    border-radius: 6px;
  }

  .askone-stop-action.ant-btn-text:hover,
  .askone-stop-action.ant-btn-text:focus {
    color: #b42318 !important;
    background: #fff1f1 !important;
    border-color: rgba(180, 35, 24, 0.3) !important;
  }

  .askone-stop-action .anticon {
    color: currentColor;
  }

  @media (max-width: 720px) {
    gap: 12px;
    min-width: min(260px, calc(100vw - 32px));
  }

  @keyframes askone-processing-float-in {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(8px) scale(0.99);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) translateY(0) scale(1);
    }
  }

  @keyframes askone-processing-pulse {
    0%,
    100% {
      opacity: 0.55;
      transform: scale(0.9);
    }
    50% {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

type AskOneProcessingFloatProps = {
  label: string;
  onStop: () => Promise<void> | void;
};

export default function AskOneProcessingFloat({
  label,
  onStop,
}: AskOneProcessingFloatProps) {
  const [loading, setLoading] = useState(false);

  return (
    <ProcessingFloat data-testid="askone-processing-float">
      <span className="askone-processing-label">
        <span className="askone-processing-dot" aria-hidden="true" />
        {label}
      </span>
      <Button
        className="askone-stop-action"
        danger
        type="text"
        size="small"
        icon={<StopOutlined />}
        onClick={attachLoading(() => Promise.resolve(onStop()), setLoading)}
        disabled={loading}
      >
        停止
      </Button>
    </ProcessingFloat>
  );
}
