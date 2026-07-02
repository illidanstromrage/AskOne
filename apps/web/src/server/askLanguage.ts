import { WrenAILanguage } from '@/apollo/server/models/adaptor';

export const resolveAskOneLanguage = (
  projectLanguage?: string,
  explicitLanguage?: string,
) => {
  if (explicitLanguage) return explicitLanguage;
  const configured = WrenAILanguage[projectLanguage];
  if (!configured || configured === WrenAILanguage.EN) {
    return WrenAILanguage.ZH_CN;
  }
  return configured;
};
