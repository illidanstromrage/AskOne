import { Tag } from 'antd';
import styled from 'styled-components';
import { makeIterable } from '@/utils/iteration';

const PromptList = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 22px;

  @media (max-width: 860px) {
    grid-template-columns: 1fr;
  }
`;

const DemoBlock = styled.button`
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  min-height: 112px;
  padding: 16px;
  text-align: left;
  background: #fff;
  border: 1px solid var(--portal-border);
  border-radius: 8px;
  user-select: none;
  cursor: pointer;

  &:hover {
    border-color: var(--portal-accent);
    background: #f8fbff;
    transition: border-color ease 0.2s;
  }

  .ant-tag {
    align-self: flex-start;
    max-width: 100%;
    margin-right: 0;
    overflow: hidden;
    color: #344054;
    text-overflow: ellipsis;
    white-space: nowrap;
    background: #f7f8fa;
    border-color: var(--portal-border);
  }

  .question-text {
    color: var(--portal-text);
    font-size: 15px;
    line-height: 1.55;
  }
`;

interface Props {
  demo: any[];
  onSelect: (data: { label: string; question: string }) => void;
}

const DemoTemplate = ({ label, question, onSelect }) => {
  return (
    <DemoBlock onClick={() => onSelect({ label, question })}>
      <Tag>{label}</Tag>
      <span className="question-text">{question}</span>
    </DemoBlock>
  );
};

const DemoColumnIterator = makeIterable(DemoTemplate);

export default function DemoPrompt(props: Props) {
  const { demo, onSelect } = props;
  return (
    <div className="gray-8">
      <div className="text-medium mt-6 mb-2">推荐起点</div>
      <PromptList>
        <DemoColumnIterator data={demo} onSelect={onSelect} />
      </PromptList>
    </div>
  );
}
