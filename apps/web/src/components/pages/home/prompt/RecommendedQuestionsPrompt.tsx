import { useState, useMemo } from 'react';
import type { ComponentProps, CSSProperties } from 'react';
import clsx from 'clsx';
import styled from 'styled-components';
import { Button, Tag } from 'antd';
import BarChartOutlined from '@ant-design/icons/BarChartOutlined';
import ColumnHeightOutlined from '@ant-design/icons/ColumnHeightOutlined';
import FieldTimeOutlined from '@ant-design/icons/FieldTimeOutlined';
import FundProjectionScreenOutlined from '@ant-design/icons/FundProjectionScreenOutlined';
import LineChartOutlined from '@ant-design/icons/LineChartOutlined';
import MinusOutlined from '@ant-design/icons/MinusOutlined';
import LoadingOutlined from '@ant-design/icons/LoadingOutlined';
import PartitionOutlined from '@ant-design/icons/PartitionOutlined';
import { makeIterable } from '@/utils/iteration';
import { GroupedQuestion } from '@/hooks/useRecommendedQuestionsInstruction';

const PromptPanel = styled.div`
  margin-top: 24px;
  color: #344054;
`;

const PromptHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;

  .title {
    color: #111827;
    font-size: 15px;
    font-weight: 600;
  }

  .subtitle {
    margin-top: 3px;
    color: #667085;
    font-size: 12px;
    line-height: 1.5;
  }
`;

const CategorySectionBlock = styled.div`
  margin-top: 10px;
`;

const QuestionGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(268px, 1fr));
  gap: 10px;
`;

const QuestionBlock = styled.button`
  position: relative;
  display: flex;
  gap: 12px;
  width: 100%;
  min-height: 118px;
  padding: 14px 38px 14px 14px;
  text-align: left;
  background: linear-gradient(180deg, #ffffff 0%, #fbfcff 100%);
  border: 1px solid #e5eaf2;
  border-radius: 8px;
  user-select: none;
  cursor: pointer;
  transition:
    border-color ease 0.2s,
    background ease 0.2s,
    box-shadow ease 0.2s,
    transform ease 0.2s;

  &::before {
    content: '';
    position: absolute;
    top: 12px;
    bottom: 12px;
    left: 0;
    width: 3px;
    background: var(--question-accent, #155dfc);
    border-radius: 0 3px 3px 0;
    opacity: 0.78;
  }

  &:hover:not(.is-disabled) {
    border-color: color-mix(
      in srgb,
      var(--question-accent, #155dfc) 38%,
      #d7deea
    );
    background: #ffffff;
    box-shadow: 0 10px 24px rgba(16, 24, 40, 0.08);
    transform: translateY(-1px);
  }

  &.is-active {
    border-color: color-mix(
      in srgb,
      var(--question-accent, #155dfc) 48%,
      #d7deea
    );
    background: color-mix(in srgb, var(--question-accent, #155dfc) 6%, #ffffff);
  }

  &.is-disabled {
    opacity: 0.8;
  }

  .intent-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 34px;
    width: 34px;
    height: 34px;
    color: var(--question-accent, #155dfc);
    background: color-mix(
      in srgb,
      var(--question-accent, #155dfc) 10%,
      #ffffff
    );
    border: 1px solid
      color-mix(in srgb, var(--question-accent, #155dfc) 18%, #e5eaf2);
    border-radius: 8px;

    .anticon {
      font-size: 17px;
    }
  }

  .question-content {
    flex: 1;
    min-width: 0;
  }

  .tag-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    max-width: 100%;
    min-height: 22px;
  }

  .ant-tag,
  .intent-pill {
    max-width: 100%;
    margin-right: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ant-tag {
    color: #475467;
    background: #f8fafc;
    border-color: #e5eaf2;
  }

  .intent-pill {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 8px;
    color: var(--question-accent-strong, #0f766e);
    font-size: 12px;
    line-height: 22px;
    background: color-mix(in srgb, var(--question-accent, #0f766e) 9%, #ffffff);
    border: 1px solid
      color-mix(in srgb, var(--question-accent, #0f766e) 18%, #e5eaf2);
    border-radius: 8px;
  }

  .question-text {
    display: block;
    margin-top: 9px;
    color: #1f2937;
    font-size: 14px;
    line-height: 1.6;
  }

  .meta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
    color: #667085;
    font-size: 12px;
  }

  .meta-chip {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 7px;
    background: #f8fafc;
    border: 1px solid #edf1f7;
    border-radius: 8px;
  }

  .loading-icon {
    position: absolute;
    top: 18px;
    right: 16px;
  }
`;

const MAX_EXPANDED_QUESTIONS = 12;

interface Props {
  onSelect: (payload: { sql: string; question: string }) => void;
  recommendedQuestions: GroupedQuestion[];
  loading: boolean;
  refreshButtonProps?: ComponentProps<typeof Button>;
}

const QuestionTemplate = ({
  category,
  sql,
  question,
  onSelect,
  loading,
  selectedQuestion,
}) => {
  const isSelected = selectedQuestion === question;
  const isDisabled = loading && !isSelected;
  const intent = getQuestionIntent(question, category);
  const meta = getQuestionMeta(question, category);
  const Icon = intent.icon;

  const onClick = () => {
    if (loading) return;
    onSelect({ sql, question });
  };

  return (
    <QuestionBlock
      className={clsx({
        'is-active': isSelected,
        'is-disabled cursor-not-allowed': isDisabled,
      })}
      style={
        {
          '--question-accent': intent.accent,
          '--question-accent-strong': intent.strong,
        } as CSSProperties
      }
      onClick={onClick}
    >
      <span className="intent-icon">
        <Icon />
      </span>
      <span className="question-content">
        <span className="tag-row">
          <span className="intent-pill">{intent.label}</span>
          <Tag title={category}>{category}</Tag>
        </span>
        <span className="question-text">{question}</span>
        <span className="meta-row">
          {meta.map((item) => (
            <span className="meta-chip" key={item}>
              {item}
            </span>
          ))}
        </span>
      </span>
      {isSelected && loading && (
        <LoadingOutlined className="gray-7 loading-icon" />
      )}
    </QuestionBlock>
  );
};

const QuestionColumnIterator = makeIterable(QuestionTemplate);

const getQuestionIntent = (question: string, category = '') => {
  const text = `${category} ${question}`;
  if (/周期|趋势|同比|环比|变化|增长|下降|按.*(日|周|月|季|年)/.test(text)) {
    return {
      label: '统计周期',
      accent: '#155dfc',
      strong: '#155dfc',
      icon: FieldTimeOutlined,
    };
  }
  if (/排名|最高|最低|top|前\d+|贡献/.test(text.toLowerCase())) {
    return {
      label: '维度拆分',
      accent: '#0f766e',
      strong: '#0f766e',
      icon: PartitionOutlined,
    };
  }
  if (/分布|结构|占比|构成|集中度/.test(text)) {
    return {
      label: '结构分布',
      accent: '#7c3aed',
      strong: '#6d28d9',
      icon: FundProjectionScreenOutlined,
    };
  }
  if (/异常|波动|偏离|风险|预警/.test(text)) {
    return {
      label: '异常洞察',
      accent: '#d97706',
      strong: '#b45309',
      icon: LineChartOutlined,
    };
  }
  if (/率|金额|数量|收入|成本|利润|余额|资产|指标|对比/.test(text)) {
    return {
      label: '指标表现',
      accent: '#2563eb',
      strong: '#1d4ed8',
      icon: BarChartOutlined,
    };
  }
  return {
    label: '业务问题',
    accent: '#475467',
    strong: '#344054',
    icon: BarChartOutlined,
  };
};

const getQuestionMeta = (question: string, category = '') => {
  const text = `${category} ${question}`;
  const meta = [
    /周期|趋势|同比|环比|日期|时间|日|周|月|季|年/.test(text)
      ? '含统计周期'
      : '',
    /按|维度|拆分|排名|分布|结构|贡献/.test(text) ? '含分析维度' : '',
    /指标|率|额|金额|数量|收入|成本|利润|余额|资产|记录数/.test(text)
      ? '含核心指标'
      : '',
  ].filter(Boolean);
  return meta.length ? meta.slice(0, 3) : ['业务口径'];
};

export default function RecommendedQuestionsPrompt(props: Props) {
  const { onSelect, recommendedQuestions, loading, refreshButtonProps } = props;

  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [selectedQuestion, setSelectedQuestion] = useState<string>('');

  const questionList = useMemo(() => {
    return recommendedQuestions.slice(
      0,
      isExpanded ? undefined : MAX_EXPANDED_QUESTIONS,
    );
  }, [recommendedQuestions, isExpanded]);

  const onHandleToggle = () => setIsExpanded((prev) => !prev);

  const showExpandButton = recommendedQuestions.length > MAX_EXPANDED_QUESTIONS;

  const onSelectQuestion = (payload: { sql: string; question: string }) => {
    onSelect(payload);
    setSelectedQuestion(payload.question);
  };

  return (
    <PromptPanel>
      <PromptHeader>
        <div>
          <div className="title">推荐问题</div>
          <div className="subtitle">
            优先围绕通用问数范围的统计周期、分析维度和核心指标生成。
          </div>
        </div>
        {refreshButtonProps && (
          <Button size="small" type="text" {...refreshButtonProps} />
        )}
      </PromptHeader>
      <CategorySectionBlock>
        <QuestionGrid>
          <QuestionColumnIterator
            data={questionList}
            onSelect={onSelectQuestion}
            loading={loading}
            selectedQuestion={selectedQuestion}
          />
        </QuestionGrid>
        {showExpandButton && (
          <div className="text-right">
            <Button
              onClick={() => onHandleToggle()}
              className="gray-6 mt-2"
              type="text"
              size="small"
              icon={isExpanded ? <MinusOutlined /> : <ColumnHeightOutlined />}
            >
              {isExpanded ? '收起' : '展开全部'}
            </Button>
          </div>
        )}
      </CategorySectionBlock>
    </PromptPanel>
  );
}
