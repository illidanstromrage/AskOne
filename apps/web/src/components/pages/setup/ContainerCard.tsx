import styled from 'styled-components';
import { Card, Steps } from 'antd';

const Container = styled.div<{ maxWidth?: number }>`
  max-width: ${(props) => props.maxWidth || 1200}px;
  margin: 32px auto;
  padding: 0 24px;
`;

const StyledCard = styled(Card)`
  overflow: hidden;
  border: 1px solid var(--askone-border-subtle, var(--gray-4));
  border-radius: 8px;
  box-shadow: var(--askone-shadow-panel, 0 8px 24px rgba(15, 23, 42, 0.06));
  color: #1f2937;
  font-size: 14px;
  line-height: 1.65;

  .ant-card-body {
    padding: 0;
  }

  h1.ant-typography,
  .ant-typography h1 {
    margin-bottom: 8px;
    color: #111827;
    font-size: 24px;
    font-weight: 650;
    line-height: 32px;
    letter-spacing: 0;
  }

  .ant-typography {
    line-height: 1.7;
  }

  .ant-form-item-label > label {
    color: #374151;
    font-size: 13px;
    font-weight: 600;
  }

  .ant-input,
  .ant-select,
  .ant-table,
  .ant-btn {
    font-size: 14px;
  }
`;

const StepHeader = styled.div`
  padding: 18px 28px;
  background: linear-gradient(180deg, #ffffff 0%, #f8fafc 100%);
  border-bottom: 1px solid var(--askone-border-subtle, var(--gray-4));

  .ant-steps-item-title {
    color: #111827;
    font-size: 14px;
    font-weight: 600;
  }

  .ant-steps-item-description {
    font-size: 12px;
  }
`;

const Content = styled.div`
  padding: 26px 36px 32px;
`;

interface Props {
  step: number;
  children: React.ReactNode;
  maxWidth?: number;
}

export default function ContainerCard(props: Props) {
  const { step, maxWidth } = props;

  return (
    <Container maxWidth={maxWidth}>
      <StyledCard>
        <StepHeader>
          <Steps current={step}>
            <Steps.Step title="连接数据源" />
            <Steps.Step title="选择数据表" />
            <Steps.Step title="定义关系" />
          </Steps>
        </StepHeader>
        <Content>{props.children}</Content>
      </StyledCard>
    </Container>
  );
}
