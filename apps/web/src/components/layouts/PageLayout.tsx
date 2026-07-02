import { Typography } from 'antd';
import styled from 'styled-components';

interface PageLayoutProps {
  title: string | React.ReactNode;
  description?: string | React.ReactNode;
  children: React.ReactNode;
  titleExtra?: string | React.ReactNode;
}

export default function PageLayout(props: PageLayoutProps) {
  const { title, titleExtra, description, children } = props;
  return (
    <div className="px-6 py-5">
      <PageHeader className="d-flex align-center justify-space-between mb-4">
        <div>
          <Typography.Title level={4} className="mb-1 page-layout-title">
            {title}
          </Typography.Title>
          {description && (
            <Typography.Text className="page-layout-description">
              {description}
            </Typography.Text>
          )}
        </div>
        {titleExtra}
      </PageHeader>
      <div>{children}</div>
    </div>
  );
}

const PageHeader = styled.div`
  padding: 4px 2px 2px;

  .page-layout-title {
    display: flex;
    align-items: center;
    color: var(--askone-text-primary) !important;
    font-size: 18px !important;
    font-weight: 720 !important;
    line-height: 26px !important;
    letter-spacing: 0;
  }

  .page-layout-description {
    display: block;
    max-width: 760px;
    color: var(--askone-text-secondary);
    font-size: 13px;
    line-height: 22px;
  }

  @media (max-width: 720px) {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
  }
`;
