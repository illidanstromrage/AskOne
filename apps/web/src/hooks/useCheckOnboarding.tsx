import { useEffect } from 'react';
import { useRouter } from 'next/router';
import { useOnboardingStatusQuery } from '@/apollo/client/graphql/onboarding.generated';
import { OnboardingStatus } from '@/apollo/client/graphql/__types__';
import { Path } from '@/utils/enum';

const redirectRoute = {
  [OnboardingStatus.DATASOURCE_SAVED]: Path.OnboardingModels,
  [OnboardingStatus.ONBOARDING_FINISHED]: Path.Modeling,
  [OnboardingStatus.WITH_SAMPLE_DATASET]: Path.Modeling,
};

export const useWithOnboarding = () => {
  const router = useRouter();
  const { data, loading } = useOnboardingStatusQuery();

  const onboardingStatus = data?.onboardingStatus?.status;

  useEffect(() => {
    const pathname = router.pathname;

    if (!pathname.startsWith(Path.Onboarding) || !onboardingStatus) {
      return;
    }

    const newPath = redirectRoute[onboardingStatus];

    if (newPath && newPath !== Path.Modeling && newPath !== pathname) {
      router.push(newPath);
      return;
    }

    if (
      pathname === Path.OnboardingRelationships &&
      onboardingStatus === OnboardingStatus.WITH_SAMPLE_DATASET
    ) {
      router.push(Path.Modeling);
    }
  }, [onboardingStatus, router.pathname]);

  return {
    loading,
    onboardingStatus,
  };
};

export default function useOnboardingStatus() {
  const { data, loading, error, refetch } = useOnboardingStatusQuery();

  return {
    loading,
    error,
    refetch,
    onboardingStatus: data?.onboardingStatus?.status,
  };
}
