import {
  ApiType,
  ApiHistory,
  ApiHistoryQueryFilter,
} from '@server/repositories/apiHistoryRepository';
import { IContext } from '@server/types';
import {
  canAccessFunctionalModule,
  canManageSystemSettings,
} from '@/lib/authorization';
import { getRequestContext } from '@/lib/requestContext';
import { listAccessibleProjects } from '@/lib/projects';

export interface ApiHistoryFilter {
  apiType?: ApiType;
  statusCode?: number;
  threadId?: string;
  projectId?: number;
  startDate?: string;
  endDate?: string;
}

export interface ApiHistoryPagination {
  offset: number;
  limit: number;
}

const MAX_PAGE_SIZE = 100;

const statusError = (message: string, statusCode: number) => {
  const error = new Error(message) as Error & { statusCode?: number };
  error.statusCode = statusCode;
  return error;
};

const normalizeStatusCodeRange = (statusCode?: number) => {
  const code = Number(statusCode);
  if (!Number.isFinite(code)) return null;
  if (code % 100 === 0 && [200, 300, 400, 500].includes(code)) {
    return { min: code, max: code + 99 };
  }
  return null;
};

const toValidDate = (value?: string) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

/**
 * Sanitize response payload to remove large data fields
 * This prevents excessive data transfer when displaying API history
 * @param payload The response payload to sanitize
 * @param apiType The type of API that generated this response
 */
const sanitizeResponsePayload = (payload: any, apiType?: ApiType): any => {
  if (!payload) return payload;

  const sanitized = { ...payload };

  // Handle specifically RUN_SQL responses that contain large record sets
  if (apiType === ApiType.RUN_SQL) {
    // Remove records array but keep metadata about how many records were returned
    if (sanitized.records && Array.isArray(sanitized.records)) {
      const recordCount = sanitized.records.length;
      sanitized.records = [`${recordCount} records omitted`];
    }
  }

  // Handle specifically GENERATE_VEGA_CHART responses that contain large data values
  if (apiType === ApiType.GENERATE_VEGA_CHART) {
    // Remove vegaSpec.data.values array but keep the structure
    if (
      sanitized.vegaSpec?.data?.values &&
      Array.isArray(sanitized.vegaSpec.data.values)
    ) {
      const dataCount = sanitized.vegaSpec.data.values.length;
      sanitized.vegaSpec.data.values = [`${dataCount} data points omitted`];
    }
  }

  return sanitized;
};

export class ApiHistoryResolver {
  constructor() {
    this.getApiHistory = this.getApiHistory.bind(this);
  }

  /**
   * Get API history with filtering and pagination
   */
  public async getApiHistory(
    _root: unknown,
    args: {
      filter?: ApiHistoryFilter;
      pagination: ApiHistoryPagination;
    },
    ctx: IContext,
  ) {
    const { filter, pagination } = args;
    const offset = Math.max(0, Number(pagination.offset) || 0);
    const limit = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(pagination.limit) || 20),
    );

    // Build filter criteria
    const filterCriteria: ApiHistoryQueryFilter = {};

    if (filter) {
      if (filter.apiType) {
        filterCriteria.apiType = filter.apiType;
      }

      if (filter.statusCode) {
        const statusCodeRange = normalizeStatusCodeRange(filter.statusCode);
        if (statusCodeRange) {
          filterCriteria.statusCodeRange = statusCodeRange;
        } else {
          filterCriteria.statusCode = filter.statusCode;
        }
      }

      if (filter.threadId) {
        filterCriteria.threadId = filter.threadId;
      }
    }

    Object.assign(
      filterCriteria,
      await this.resolveAuthorizedProjectFilter(filter?.projectId),
    );

    // Handle date filtering
    const dateFilter: { startDate?: Date; endDate?: Date } = {};
    const startDate = toValidDate(filter?.startDate);
    const endDate = toValidDate(filter?.endDate);
    if (startDate) dateFilter.startDate = startDate;
    if (endDate) dateFilter.endDate = endDate;

    // Get total count for pagination info
    const total = await ctx.apiHistoryRepository.count(
      filterCriteria,
      dateFilter,
    );

    if (total === 0 || total <= offset) {
      return {
        items: [],
        total,
        hasMore: false,
      };
    }

    // Get paginated items
    const items = await ctx.apiHistoryRepository.findAllWithPagination(
      filterCriteria,
      dateFilter,
      {
        offset,
        limit,
        orderBy: { createdAt: 'desc' },
      },
    );

    return {
      items,
      total,
      hasMore: offset + limit < total,
    };
  }

  private async resolveAuthorizedProjectFilter(projectId?: number) {
    const requestContext = getRequestContext();
    const roles = requestContext.roles || [];
    const email = requestContext.email || '';
    const userId = requestContext.userId || email;

    if (!userId || !email) {
      throw statusError('Unauthorized', 401);
    }

    if (canManageSystemSettings(roles)) {
      return projectId ? { projectId: Number(projectId) } : {};
    }

    const projects = await listAccessibleProjects({
      userId,
      email,
      displayName: email,
      roles,
      workspaceId: 'default',
      currentProjectId: requestContext.currentProjectId,
    });

    const authorizedProjectIds: number[] = [];
    for (const project of projects) {
      const accessibleProjectId = Number(project.id);
      if (
        Number.isFinite(accessibleProjectId) &&
        (await canAccessFunctionalModule({
          projectId: accessibleProjectId,
          email,
          roles,
          module: 'api-management',
        }))
      ) {
        authorizedProjectIds.push(accessibleProjectId);
      }
    }

    if (!authorizedProjectIds.length) {
      throw statusError('无权查看 API 调用明细', 403);
    }

    if (projectId) {
      const requestedProjectId = Number(projectId);
      if (!authorizedProjectIds.includes(requestedProjectId)) {
        throw statusError('无权查看当前项目 API 调用明细', 403);
      }
      return { projectId: requestedProjectId };
    }

    return { projectIds: authorizedProjectIds };
  }

  /**
   * Resolver for ApiHistoryResponse fields
   */
  public getApiHistoryNestedResolver = () => ({
    createdAt: (apiHistory: ApiHistory) => {
      return apiHistory.createdAt
        ? new Date(apiHistory.createdAt).toISOString()
        : null;
    },
    updatedAt: (apiHistory: ApiHistory) => {
      return apiHistory.updatedAt
        ? new Date(apiHistory.updatedAt).toISOString()
        : null;
    },
    responsePayload: (apiHistory: ApiHistory) => {
      if (!apiHistory.responsePayload) return null;

      // If the response payload is an array, return it as is
      if (Array.isArray(apiHistory.responsePayload))
        return apiHistory.responsePayload;

      // Otherwise, sanitize the response payload
      return sanitizeResponsePayload(
        apiHistory.responsePayload,
        apiHistory.apiType,
      );
    },
  });
}
