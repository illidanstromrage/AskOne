import {
  Button,
  Card,
  Modal,
  Select,
  Row,
  Col,
  Form,
  message,
  Typography,
  Tag,
  Alert,
  Space,
} from 'antd';
import { useRouter } from 'next/router';
import { Path } from '@/utils/enum';
import {
  useResetCurrentProjectMutation,
  useUpdateCurrentProjectMutation,
} from '@/apollo/client/graphql/settings.generated';
import { getLanguageText } from '@/utils/language';
import { ProjectLanguage } from '@/apollo/client/graphql/__types__';

const { Paragraph, Text, Title } = Typography;

interface Props {
  data: { language: string };
}

export default function ProjectSettings(props: Props) {
  const { data } = props;
  const router = useRouter();
  const [form] = Form.useForm();
  const [resetCurrentProject, { client }] = useResetCurrentProjectMutation({
    onError: (error) => console.error(error),
  });
  const languageOptions = Object.keys(ProjectLanguage).map((key) => {
    return { label: getLanguageText(key as ProjectLanguage), value: key };
  });

  const [updateCurrentProject, { loading }] = useUpdateCurrentProjectMutation({
    refetchQueries: ['GetSettings'],
    onError: (error) => console.error(error),
    onCompleted: () => {
      message.success('项目语言已更新。');
    },
  });

  const reset = () => {
    Modal.confirm({
      title: '确定要重置项目吗？',
      content: '重置会删除当前项目配置、建模内容和首页问答记录。',
      okButtonProps: { danger: true },
      okText: '重置',
      onOk: async () => {
        await resetCurrentProject();
        client.clearStore();
        router.push(Path.OnboardingConnection);
      },
    });
  };

  const submit = () => {
    form
      .validateFields()
      .then((values) => {
        updateCurrentProject({ variables: { data: values } });
      })
      .catch((error) => console.error(error));
  };

  return (
    <div className="p-6">
      <Form
        form={form}
        layout="vertical"
        initialValues={{ language: data.language }}
      >
        <Card className="portal-panel" bodyStyle={{ padding: 28 }}>
          <span className="portal-kicker">语言与体验</span>
          <Title level={4} className="mt-3 mb-2">
            项目语言
          </Title>
          <Paragraph type="secondary">
            当前已把主流程界面固定为简体中文；此处继续控制 AI 回复、SQL
            解释和推荐问题的语言。
          </Paragraph>
          <Space size={[6, 6]} wrap className="mb-3">
            <Tag color="blue">当前 {getLanguageText(data.language as any)}</Tag>
            <Tag>项目级</Tag>
          </Space>
          <Form.Item label="AI 回复语言">
            <Row gutter={16} wrap={false}>
              <Col className="flex-grow-1">
                <Form.Item name="language" noStyle>
                  <Select
                    placeholder="选择语言"
                    showSearch
                    options={languageOptions}
                  />
                </Form.Item>
              </Col>
              <Col>
                <Button
                  type="primary"
                  style={{ width: 92 }}
                  onClick={submit}
                  loading={loading}
                >
                  保存
                </Button>
              </Col>
            </Row>
          </Form.Item>
        </Card>
      </Form>
      <Card className="portal-panel mt-4" bodyStyle={{ padding: 28 }}>
        <Text strong>危险操作</Text>
        <Paragraph type="secondary" className="mt-2">
          重置会删除当前项目配置、建模内容和首页问答记录，请谨慎操作。
        </Paragraph>
        <Alert
          className="mb-3"
          type="warning"
          showIcon
          message="重置不可逆"
          description="重置前请确认当前项目的数据源、模型和问数历史不再需要保留。"
        />
        <Button danger onClick={reset}>
          重置项目
        </Button>
      </Card>
    </div>
  );
}
