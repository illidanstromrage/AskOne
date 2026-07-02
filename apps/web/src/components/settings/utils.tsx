import { SETTINGS } from '@/utils/enum';
import DatabaseOutlined from '@ant-design/icons/DatabaseOutlined';
import ProjectOutlined from '@ant-design/icons/ProjectOutlined';
import RobotOutlined from '@ant-design/icons/RobotOutlined';
import TeamOutlined from '@ant-design/icons/TeamOutlined';
import SafetyCertificateOutlined from '@ant-design/icons/SafetyCertificateOutlined';
import BgColorsOutlined from '@ant-design/icons/BgColorsOutlined';
import ControlOutlined from '@ant-design/icons/ControlOutlined';
import ApiOutlined from '@ant-design/icons/ApiOutlined';
import ApartmentOutlined from '@ant-design/icons/ApartmentOutlined';
import DashboardOutlined from '@ant-design/icons/DashboardOutlined';
import CloudServerOutlined from '@ant-design/icons/CloudServerOutlined';
import FileSearchOutlined from '@ant-design/icons/FileSearchOutlined';
import AppstoreOutlined from '@ant-design/icons/AppstoreOutlined';

export const getSettingMenu = (menu: SETTINGS) =>
  ({
    [SETTINGS.SYSTEM_OVERVIEW]: {
      icon: DashboardOutlined,
      label: '系统总览',
      description: '服务、项目和 Runtime 状态。',
    },
    [SETTINGS.DATA_SOURCE]: {
      icon: DatabaseOutlined,
      label: '数据源配置',
      description: '项目数据源与连接。',
    },
    [SETTINGS.SYSTEM_RUNTIME]: {
      icon: CloudServerOutlined,
      label: 'Runtime 集群',
      description: '容器、资源和日志。',
    },
    [SETTINGS.SYSTEM_TOOLS]: {
      icon: ApartmentOutlined,
      label: '工具注册表',
      description: 'Runtime 工具、版本和风险等级。',
    },
    [SETTINGS.SYSTEM_AUDIT]: {
      icon: FileSearchOutlined,
      label: '审计日志',
      description: '配置、工具、容器和阻断记录。',
    },
    [SETTINGS.CAPABILITY_CENTER]: {
      icon: AppstoreOutlined,
      label: '能力中心',
      description: '项目能力装载清单。',
    },
    [SETTINGS.PROJECT_OVERVIEW]: {
      icon: DashboardOutlined,
      label: '项目总览',
      description: '数据源、知识和问数状态。',
    },
    [SETTINGS.AI_MODEL]: {
      icon: RobotOutlined,
      label: '大模型配置',
      description: '供应商、默认模型和调用参数。',
    },
    [SETTINGS.API]: {
      icon: ApiOutlined,
      label: 'API 与统计',
      description: '问数与调用统计。',
    },
    [SETTINGS.USERS]: {
      icon: TeamOutlined,
      label: '用户与成员',
      description: '账号、成员状态和项目范围。',
    },
    [SETTINGS.PERMISSION]: {
      icon: SafetyCertificateOutlined,
      label: '权限配置',
      description: '角色、数据范围和管理权限。',
    },
    [SETTINGS.APPEARANCE]: {
      icon: BgColorsOutlined,
      label: '外观设置',
      description: '配置品牌、主题颜色、登录页和平台展示。',
    },
    [SETTINGS.SYSTEM]: {
      icon: ControlOutlined,
      label: '系统参数',
      description: '限制、上下文和审计。',
    },
    [SETTINGS.PROJECT]: {
      icon: ProjectOutlined,
      label: '项目配置',
      description: '回复语言和重置策略。',
    },
    [SETTINGS.PROJECT_BINDINGS]: {
      icon: ProjectOutlined,
      label: '项目大模型绑定',
      description: '项目级大模型 Profile。',
    },
    [SETTINGS.PROJECT_MCPS]: {
      icon: ApartmentOutlined,
      label: '项目 MCP',
      description: '项目工具与上下文。',
    },
    [SETTINGS.PROJECT_TOOLS]: {
      icon: ControlOutlined,
      label: '项目工具策略',
      description: 'Runtime 工具与确认策略。',
    },
  })[menu] || null;
