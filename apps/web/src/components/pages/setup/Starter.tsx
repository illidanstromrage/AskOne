import Link from 'next/link';
import { ComponentProps, useState } from 'react';
import { Typography, Row, Col } from 'antd';
import { getDataSources, getTemplates } from './utils';
import { makeIterable } from '@/utils/iteration';
import ButtonItem from './ButtonItem';
import {
  DataSourceName,
  SampleDatasetName,
} from '@/apollo/client/graphql/__types__';

const ButtonTemplate = (props: ComponentProps<typeof ButtonItem>) => {
  return (
    <Col xs={24} sm={12} md={8} lg={6} key={props.label}>
      <ButtonItem {...props} />
    </Col>
  );
};

const DataSourceIterator = makeIterable(ButtonTemplate);
const TemplatesIterator = makeIterable(ButtonTemplate);

export default function Starter(props) {
  const { onNext, submitting } = props;

  const [template, setTemplate] = useState<SampleDatasetName>();

  const dataSources = getDataSources();
  const templates = getTemplates();

  const onSelectDataSource = (value: DataSourceName) => {
    onNext && onNext({ dataSource: value });
  };

  const onSelectTemplate = (value: string) => {
    setTemplate(value as SampleDatasetName);
    onNext && onNext({ template: value });
  };

  return (
    <>
      <Typography.Title level={1} className="mb-3">
        连接数据源
      </Typography.Title>
      <Typography.Text>
        选择当前项目要接入的业务数据库。更多连接器和凭据管理可在{' '}
        <Link
          href="/settings/datasources"
          target="_blank"
          rel="noopener noreferrer"
        >
          配置中心
        </Link>
        查看。
      </Typography.Text>
      <Row className="mt-6" gutter={[16, 16]}>
        <DataSourceIterator
          data={dataSources}
          onSelect={onSelectDataSource}
          submitting={submitting}
        />
      </Row>

      <div className="py-8" />

      <Typography.Title level={1} className="mb-3">
        使用示例数据体验
      </Typography.Title>
      <Typography.Text type="secondary">
        也可以先用示例项目熟悉建模和问数流程。
      </Typography.Text>
      <Row className="mt-6" gutter={[16, 16]}>
        <TemplatesIterator
          data={templates}
          onSelect={onSelectTemplate}
          submitting={submitting}
          selectedTemplate={template}
        />
      </Row>

      <div className="py-12" />
    </>
  );
}
