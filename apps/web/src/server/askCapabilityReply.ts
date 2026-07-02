import {
  isAskPlusGeneralCapabilityIntroQuestion,
  isAskPlusPureGreetingQuestion,
} from '@/server/askPlus/runtimeCapabilities';

export type StaticAskCapabilityMode = 'ask' | 'askPlus';

const ASK_GREETING_REPLY =
  '你好，我可以先帮你把业务问题收敛成可查的数据口径，再查数据、生成 SQL、解释结果，并给出基础图表建议。你可以直接说想了解的业务场景、数据对象、指标或时间范围。';

const ASK_CAPABILITY_REPLY =
  '可以，我主要帮你把业务问题收敛成可查的数据口径，再查数据、生成 SQL、解释结果，并给出基础图表建议。你可以直接说想了解的业务场景、数据对象、指标或时间范围。';

const ASK_PLUS_GREETING_REPLY =
  '你好，我可以先帮你澄清目标和口径，再查数据、生成 SQL、解释结果；需要附件、文件、图表、报告、Excel 或 PPT 时也可以进深度分析。你可以直接说业务目标、数据来源或想要的产物。';

const ASK_PLUS_CAPABILITY_REPLY =
  '可以，我可以先帮你澄清目标和口径，再查数据、生成 SQL、解释结果；需要附件、文件、图表、报告、Excel 或 PPT 时也可以进深度分析。你可以直接说业务目标、数据来源或想要的产物。';

export const getStaticAskCapabilityReply = ({
  question,
  mode,
}: {
  question: string;
  mode: StaticAskCapabilityMode;
}) => {
  if (isAskPlusGeneralCapabilityIntroQuestion(question)) {
    if (isAskPlusPureGreetingQuestion(question)) {
      return mode === 'askPlus' ? ASK_PLUS_GREETING_REPLY : ASK_GREETING_REPLY;
    }
    return mode === 'askPlus'
      ? ASK_PLUS_CAPABILITY_REPLY
      : ASK_CAPABILITY_REPLY;
  }
  return null;
};
