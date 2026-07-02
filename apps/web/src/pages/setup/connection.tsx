import { useMemo } from 'react';
import SimpleLayout from '@/components/layouts/SimpleLayout';
import ContainerCard from '@/components/pages/setup/ContainerCard';
import useSetupConnection from '@/hooks/useSetupConnection';
import { SETUP_STEPS } from '@/components/pages/setup/utils';

export default function SetupConnection() {
  const { stepKey, dataSource, onNext, onBack, submitting, connectError } =
    useSetupConnection();

  const current = useMemo(() => SETUP_STEPS[stepKey], [stepKey]);

  return (
    <SimpleLayout>
      <ContainerCard step={current.step} maxWidth={current.maxWidth}>
        <current.component
          dataSource={dataSource}
          onBack={onBack}
          onNext={onNext}
          submitting={submitting}
          connectError={connectError}
        />
      </ContainerCard>
    </SimpleLayout>
  );
}
