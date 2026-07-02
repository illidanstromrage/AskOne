import styled from 'styled-components';
import SimpleLayout from '@/components/layouts/SimpleLayout';
import { SettingsWorkspace } from '@/components/settings';

const Page = styled.div`
  height: calc(100vh - 64px);
  background: var(--askone-app-bg);
  overflow: hidden;
`;

const Shell = styled.div`
  height: 100%;
  padding: 0;
`;

const WorkspaceFrame = styled.div`
  height: 100%;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.94);
  border: 0;
  border-radius: 0;
  box-shadow: none;
  backdrop-filter: blur(18px);
`;

export default function SettingsPage() {
  return (
    <SimpleLayout>
      <Page>
        <Shell>
          <WorkspaceFrame>
            <SettingsWorkspace />
          </WorkspaceFrame>
        </Shell>
      </Page>
    </SimpleLayout>
  );
}
