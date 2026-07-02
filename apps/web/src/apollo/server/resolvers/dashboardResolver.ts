import { IContext } from '@server/types';
import { ChartType } from '@server/models/adaptor';
import {
  UpdateDashboardItemLayouts,
  PreviewDataResponse,
  DEFAULT_PREVIEW_LIMIT,
} from '@server/services';
import {
  Dashboard,
  DashboardItem,
  DashboardItemType,
} from '@server/repositories';
import { getLogger } from '@server/utils';
import {
  SetDashboardCacheData,
  DashboardSchedule,
  PreviewItemResponse,
} from '@server/models/dashboard';
import { getRequestContext } from '@/lib/requestContext';
import { assertCurrentFunctionalModuleAccess } from '@/lib/authorization';
import { recordAuditEvent } from '@/lib/audit';
import { appendAskExecutionAction } from '@/server/askExecution';
import { components } from '@/common';

const logger = getLogger('DashboardResolver');
logger.level = 'debug';

export class DashboardResolver {
  constructor() {
    this.getDashboard = this.getDashboard.bind(this);
    this.getDashboards = this.getDashboards.bind(this);
    this.getDashboardItems = this.getDashboardItems.bind(this);
    this.createDashboard = this.createDashboard.bind(this);
    this.updateDashboard = this.updateDashboard.bind(this);
    this.createDashboardItem = this.createDashboardItem.bind(this);
    this.updateDashboardItem = this.updateDashboardItem.bind(this);
    this.copyDashboardItem = this.copyDashboardItem.bind(this);
    this.moveDashboardItem = this.moveDashboardItem.bind(this);
    this.deleteDashboardItem = this.deleteDashboardItem.bind(this);
    this.updateDashboardItemLayouts =
      this.updateDashboardItemLayouts.bind(this);
    this.previewItemSQL = this.previewItemSQL.bind(this);
    this.setDashboardSchedule = this.setDashboardSchedule.bind(this);
  }

  public async getDashboard(
    _root: any,
    args: { where?: { id?: number } },
    ctx: IContext,
  ): Promise<
    Omit<Dashboard, 'nextScheduledAt'> & {
      schedule: DashboardSchedule;
      items: DashboardItem[];
      nextScheduledAt: string | null;
    }
  > {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const dashboard = await ctx.dashboardService.getCurrentDashboard(
      args.where?.id,
    );
    if (!dashboard) {
      throw new Error('Dashboard not found.');
    }
    const schedule = ctx.dashboardService.parseCronExpression(dashboard);
    const items = await ctx.dashboardService.getDashboardItems(dashboard.id);
    return {
      ...dashboard,
      nextScheduledAt: dashboard.nextScheduledAt
        ? new Date(dashboard.nextScheduledAt).toISOString()
        : null,
      schedule,
      items,
    };
  }

  public async getDashboards(
    _root: any,
    _args: any,
    ctx: IContext,
  ): Promise<Dashboard[]> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    return await ctx.dashboardService.getDashboards();
  }

  public async getDashboardItems(
    _root: any,
    _args: any,
    ctx: IContext,
  ): Promise<DashboardItem[]> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const dashboard = await ctx.dashboardService.getCurrentDashboard();
    if (!dashboard) {
      throw new Error('Dashboard not found.');
    }
    return await ctx.dashboardService.getDashboardItems(dashboard.id);
  }

  public async createDashboardItem(
    _root: any,
    args: {
      data: {
        itemType: DashboardItemType;
        responseId: number;
        dashboardId?: number;
      };
    },
    ctx: IContext,
  ): Promise<DashboardItem> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const { responseId, itemType, dashboardId } = args.data;
    const project = await ctx.projectService.getCurrentProject();
    const requestContext = getRequestContext();
    try {
      const dashboard =
        await ctx.dashboardService.getCurrentDashboard(dashboardId);
      const response = await ctx.askingService.getResponse(responseId);

      if (!response) {
        throw new Error(`Thread response not found. responseId: ${responseId}`);
      }
      if (!Object.keys(ChartType).includes(itemType)) {
        throw new Error(`Chart type not supported. responseId: ${responseId}`);
      }
      if (!response.chartDetail?.chartSchema) {
        throw new Error(
          `Chart schema not found in thread response. responseId: ${responseId}`,
        );
      }

      // query with cache enabled
      const deployment = await ctx.deployService.getLastDeployment(project.id);
      if (!deployment?.manifest) {
        throw new Error(
          'MODEL_NOT_DEPLOYED: 当前模型尚未成功部署，请先在建模页点击“部署”。',
        );
      }
      const mdl = deployment.manifest;
      await ctx.queryService.preview(response.sql, {
        project,
        manifest: mdl,
        limit: DEFAULT_PREVIEW_LIMIT,
        cacheEnabled: true,
        refresh: true,
      });

      const item = await ctx.dashboardService.createDashboardItem({
        dashboardId: dashboard.id,
        type: itemType,
        sql: response.sql,
        chartSchema: response.chartDetail?.chartSchema,
      });
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'pin_to_dashboard',
        status: 'success',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'dashboard_item',
        resourceId: item.id,
        metadata: {
          dashboardId: dashboard.id,
          itemType,
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'success',
        action: 'pin_to_dashboard',
        resourceType: 'dashboard_item',
        resourceId: item.id,
        metadata: {
          responseId,
          dashboardId: dashboard.id,
          itemType,
          roles: requestContext.roles,
        },
      });
      return item;
    } catch (error: any) {
      await appendAskExecutionAction(components.knex, {
        sourceType: 'thread_response',
        sourceId: String(responseId),
        projectId: project.id,
        action: 'pin_to_dashboard',
        status: 'failed',
        actorId: requestContext.userId,
        actorEmail: requestContext.email,
        resourceType: 'dashboard_item',
        metadata: {
          dashboardId,
          itemType,
          error: error?.message || String(error),
        },
      });
      await recordAuditEvent({
        eventType: 'ask_action',
        actorId: requestContext.email,
        projectId: project.id,
        status: 'failed',
        action: 'pin_to_dashboard',
        resourceType: 'dashboard_item',
        metadata: {
          responseId,
          dashboardId,
          itemType,
          error: error?.message || String(error),
          roles: requestContext.roles,
        },
      });
      throw error;
    }
  }

  public async createDashboard(
    _root: any,
    args: { data: { name: string } },
    ctx: IContext,
  ): Promise<Dashboard> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    return await ctx.dashboardService.createDashboard(args.data);
  }

  public async updateDashboard(
    _root: any,
    args: { where: { id: number }; data: { name: string } },
    ctx: IContext,
  ): Promise<Dashboard> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    return await ctx.dashboardService.updateDashboard(args.where.id, args.data);
  }

  public async updateDashboardItem(
    _root: any,
    args: { where: { id: number }; data: { displayName: string } },
    ctx: IContext,
  ): Promise<DashboardItem> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const { id } = args.where;
    const { displayName } = args.data;
    const item = await ctx.dashboardService.getDashboardItem(id);
    if (!item) {
      throw new Error(`Dashboard item not found. id: ${id}`);
    }
    return await ctx.dashboardService.updateDashboardItem(id, { displayName });
  }

  public async copyDashboardItem(
    _root: any,
    args: { data: { itemId: number; targetDashboardId: number } },
    ctx: IContext,
  ): Promise<DashboardItem> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    return await ctx.dashboardService.copyDashboardItem(args.data);
  }

  public async moveDashboardItem(
    _root: any,
    args: { data: { itemId: number; targetDashboardId: number } },
    ctx: IContext,
  ): Promise<DashboardItem> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    return await ctx.dashboardService.moveDashboardItem(args.data);
  }

  public async deleteDashboardItem(
    _root: any,
    args: { where: { id: number } },
    ctx: IContext,
  ): Promise<boolean> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const { id } = args.where;
    const item = await ctx.dashboardService.getDashboardItem(id);
    if (!item) {
      throw new Error(`Dashboard item not found. id: ${id}`);
    }
    return await ctx.dashboardService.deleteDashboardItem(id);
  }

  public async updateDashboardItemLayouts(
    _root: any,
    args: { data: { layouts: UpdateDashboardItemLayouts } },
    ctx: IContext,
  ): Promise<DashboardItem[]> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const { layouts } = args.data;
    if (layouts.length === 0) {
      throw new Error('Layouts are required.');
    }
    return await ctx.dashboardService.updateDashboardItemLayouts(layouts);
  }

  public async previewItemSQL(
    _root: any,
    args: { data: { itemId: number; limit?: number; refresh?: boolean } },
    ctx: IContext,
  ): Promise<PreviewItemResponse> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    const { itemId, limit, refresh } = args.data;
    try {
      const item = await ctx.dashboardService.getDashboardItem(itemId);
      const dashboard = await ctx.dashboardService.getCurrentDashboard(
        item.dashboardId,
      );
      const { cacheEnabled } = dashboard;
      const project = await ctx.projectService.getCurrentProject();
      const deployment = await ctx.deployService.getLastDeployment(project.id);
      if (!deployment?.manifest) {
        throw new Error(
          'MODEL_NOT_DEPLOYED: 当前模型尚未成功部署，请先在建模页点击“部署”。',
        );
      }
      const mdl = deployment.manifest;
      const data = (await ctx.queryService.preview(item.detail.sql, {
        project,
        manifest: mdl,
        limit: limit || DEFAULT_PREVIEW_LIMIT,
        cacheEnabled,
        refresh: refresh || false,
      })) as PreviewDataResponse;

      // handle data to [{ column1: value1, column2: value2, ... }]
      const values = data.data.map((val) => {
        return data.columns.reduce((acc, col, index) => {
          acc[col.name] = val[index];
          return acc;
        }, {});
      });
      return {
        cacheHit: data.cacheHit || false,
        cacheCreatedAt: data.cacheCreatedAt || null,
        cacheOverrodeAt: data.cacheOverrodeAt || null,
        override: data.override || false,
        data: values,
      } as PreviewItemResponse;
    } catch (error) {
      logger.error(`Error previewing SQL item ${itemId}: ${error}`);
      throw error;
    }
  }

  public async setDashboardSchedule(
    _root: any,
    args: { data: SetDashboardCacheData },
    ctx: IContext,
  ): Promise<Dashboard> {
    await assertCurrentFunctionalModuleAccess('dashboard');
    try {
      const dashboard = await ctx.dashboardService.getCurrentDashboard(
        args.data.dashboardId,
      );
      if (!dashboard) {
        throw new Error('Dashboard not found.');
      }

      return await ctx.dashboardService.setDashboardSchedule(
        dashboard.id,
        args.data,
      );
    } catch (error) {
      logger.error(`Failed to set dashboard schedule: ${error.message}`);
      throw error;
    }
  }
}
