import { components } from '@/common';
import { encryptConnectionInfo } from '@/apollo/server/dataSource';
import type { Manifest } from '@/apollo/server/mdl/type';
import { DataSourceName } from '@/apollo/server/types/dataSource';
import type { CompactTable } from '@/apollo/server/services/metadataService';
import {
  handleNestedColumns,
  replaceInvalidReferenceName,
  transformInvalidColumnName,
} from '@/apollo/server/utils/model';

type DemoSourceConfig = {
  key: string;
  projectName: string;
  database: string;
  tables: string[];
  sqlPairs: Array<{ question: string; sql: string }>;
};

type DemoProjectRef = {
  id: number;
  key: string;
  name: string;
  tables: string[];
};

const DEMO_PROJECTS: DemoSourceConfig[] = [
  {
    key: 'sales_orders',
    projectName: 'AskOne Demo · Sales Orders',
    database: 'superset_sales_demo',
    tables: ['sales_orders'],
    sqlPairs: [
      {
        question: '按地区统计订单金额总和和订单数，按订单金额降序返回',
        sql: `SELECT region, SUM(revenue) AS order_amount, COUNT(*) AS order_count
FROM sales_orders
GROUP BY region
ORDER BY order_amount DESC;`,
      },
    ],
  },
  {
    key: 'regional_targets',
    projectName: 'AskOne Demo · Regional Targets',
    database: 'superset_sales_demo',
    tables: ['regional_targets'],
    sqlPairs: [
      {
        question: '按月份查看目标金额和实际金额',
        sql: `SELECT order_month, target_amount, actual_amount
FROM regional_targets
ORDER BY order_month;`,
      },
    ],
  },
  {
    key: 'campaign_performance',
    projectName: 'AskOne Demo · Campaign Performance',
    database: 'superset_marketing_demo',
    tables: ['campaign_performance'],
    sqlPairs: [
      {
        question: '按渠道统计花费、转化和收入，按收入降序返回',
        sql: `SELECT channel, SUM(spend) AS total_spend, SUM(conversions) AS total_conversions, SUM(revenue) AS total_revenue
FROM campaign_performance
GROUP BY channel
ORDER BY total_revenue DESC;`,
      },
    ],
  },
  {
    key: 'lead_funnel',
    projectName: 'AskOne Demo · Lead Funnel',
    database: 'superset_marketing_demo',
    tables: ['lead_funnel'],
    sqlPairs: [
      {
        question: '查看各阶段线索数量和转化率',
        sql: `SELECT stage, leads, conversion_rate
FROM lead_funnel
ORDER BY stage;`,
      },
    ],
  },
];

const LEGACY_DEMO_PROJECT_NAME =
  process.env.INTELLIGENT_REPORTS_PROJECT_NAME ||
  'AskOne Intelligent Reports Demo';

const isDemoProjectEnabled = () =>
  String(process.env.INTELLIGENT_REPORTS_DEMO_PROJECT_ENABLED || '')
    .trim()
    .toLowerCase() === 'true';

const readDemoConnectionBase = () => ({
  host: process.env.INTELLIGENT_REPORTS_DEMO_DB_HOST || 'postgres',
  port: Number(process.env.INTELLIGENT_REPORTS_DEMO_DB_PORT || 5432),
  user: process.env.INTELLIGENT_REPORTS_DEMO_DB_USER || 'wren',
  password: process.env.INTELLIGENT_REPORTS_DEMO_DB_PASSWORD || 'wren',
  ssl:
    String(process.env.INTELLIGENT_REPORTS_DEMO_DB_SSL || '')
      .trim()
      .toLowerCase() === 'true',
});

const findProjectByName = async (projectName: string) => {
  const projects = await components.projectRepository.findAllBy({
    displayName: projectName,
    type: DataSourceName.POSTGRES,
  });
  return projects[0] || null;
};

const findMatchingTable = (tables: CompactTable[], tableName: string) =>
  tables.find((table) => {
    if (table.name === tableName) return true;
    const lastPart = String(table.name || '')
      .split('.')
      .pop();
    return lastPart === tableName;
  });

const ensureProjectRow = async (config: DemoSourceConfig) => {
  const byName = await findProjectByName(config.projectName);
  if (byName) return byName;

  const legacy =
    config.key === 'sales_orders'
      ? await findProjectByName(LEGACY_DEMO_PROJECT_NAME)
      : null;

  const payload = {
    displayName: config.projectName,
    type: DataSourceName.POSTGRES,
    catalog: 'wrenai',
    schema: 'public',
    connectionInfo: encryptConnectionInfo(DataSourceName.POSTGRES, {
      ...readDemoConnectionBase(),
      database: config.database,
    }),
  };

  if (legacy) {
    return await components.projectRepository.updateOne(legacy.id, payload);
  }

  return await components.projectRepository.createOne(payload);
};

const ensureProjectModels = async (
  projectId: number,
  projectTables: string[],
  projectName: string,
) => {
  const existingModels = await components.modelRepository.findAllBy({
    projectId,
  });
  const existingSourceTables = new Set(
    existingModels.map((model) => String(model.sourceTableName || '')),
  );
  const existingReferenceNames = new Set(
    existingModels.map((model) => String(model.referenceName || '')),
  );

  const project = await components.projectRepository.findOneBy({
    id: projectId,
  });
  if (!project) throw new Error(`项目 ${projectId} 不存在`);

  const tables = await components.metadataService.listTables(project);
  const selectedTables = projectTables
    .map((tableName) => findMatchingTable(tables, tableName))
    .filter(Boolean) as CompactTable[];

  if (selectedTables.length !== projectTables.length) {
    const found = new Set(selectedTables.map((table) => table.name));
    const missing = projectTables.filter(
      (tableName) =>
        !Array.from(found).some(
          (item) => item === tableName || item.endsWith(`.${tableName}`),
        ),
    );
    throw new Error(
      `${projectName} 缺少测试表：${missing.join(', ')}。请确认本地 demo postgres 已准备好这些表。`,
    );
  }

  const tablesToCreate = selectedTables.filter((table) => {
    const referenceName = replaceInvalidReferenceName(table.name);
    return (
      !existingSourceTables.has(table.name) &&
      !existingReferenceNames.has(referenceName)
    );
  });

  if (!tablesToCreate.length) return selectedTables;

  const createdModels = await components.modelRepository.createMany(
    tablesToCreate.map((table) => ({
      projectId,
      displayName: table.name,
      referenceName: replaceInvalidReferenceName(table.name),
      sourceTableName: table.name,
      cached: false,
      refreshTime: null,
      properties: table.properties ? JSON.stringify(table.properties) : null,
    })),
  );

  const columnValues = tablesToCreate.flatMap((table) => {
    const model = createdModels.find(
      (item) => item.sourceTableName === table.name,
    );
    if (!model) return [];
    return (table.columns || []).map((column) => ({
      modelId: model.id,
      isCalculated: false,
      displayName: column.name,
      referenceName: transformInvalidColumnName(column.name),
      sourceColumnName: column.name,
      type: column.type || 'string',
      notNull: Boolean(column.notNull),
      isPk: table.primaryKey === column.name,
      properties: column.properties ? JSON.stringify(column.properties) : null,
    }));
  });

  const createdColumns =
    await components.modelColumnRepository.createMany(columnValues);

  const nestedColumnValues = tablesToCreate.flatMap((table) =>
    (table.columns || []).flatMap((column) => {
      const model = createdModels.find(
        (item) => item.sourceTableName === table.name,
      );
      if (!model) return [];
      const createdColumn = createdColumns.find(
        (item) =>
          item.modelId === model.id && item.sourceColumnName === column.name,
      );
      if (!createdColumn) return [];
      return handleNestedColumns(column, {
        modelId: model.id,
        columnId: createdColumn.id,
        sourceColumnName: createdColumn.sourceColumnName,
      });
    }),
  );

  if (nestedColumnValues.length) {
    await components.modelNestedColumnRepository.createMany(nestedColumnValues);
  }

  return selectedTables;
};

const ensureProjectSqlPairs = async (
  projectId: number,
  pairs: DemoSourceConfig['sqlPairs'],
) => {
  const existing = await components.sqlPairRepository.findAllBy({ projectId });
  const existingQuestions = new Set(existing.map((item) => item.question));
  const pairsToCreate = pairs
    .filter((item) => !existingQuestions.has(item.question))
    .map((item) => ({
      projectId,
      question: item.question,
      sql: item.sql,
    }));
  if (!pairsToCreate.length) return;
  await components.sqlPairRepository.createMany(pairsToCreate);
};

const buildManifest = (tables: CompactTable[]): Manifest => ({
  catalog: 'wrenai',
  schema: 'public',
  models: tables.map((table) => {
    const primaryKeys = table.primaryKey ? [table.primaryKey] : [];
    return {
      name: replaceInvalidReferenceName(table.name),
      tableReference: {
        schema: 'public',
        table: table.name,
      },
      columns: (table.columns || []).map((column) => ({
        name: transformInvalidColumnName(column.name),
        type: column.type || 'string',
        isCalculated: false,
        notNull: Boolean(column.notNull),
        properties: {
          displayName: column.name,
        },
      })),
      primaryKey: primaryKeys[0] || '',
      cached: false,
      refreshTime: null,
      properties: {
        displayName: table.name,
        primaryKeys,
      },
    };
  }),
  relationships: [],
});

const ensureProjectDeployment = async (
  projectId: number,
  selectedTables: CompactTable[],
) => {
  if (!selectedTables.length) return;
  const manifest = buildManifest(selectedTables);
  await components.deployService.deploy(manifest, projectId, false);
};

const ensureDemoProject = async (
  config: DemoSourceConfig,
): Promise<DemoProjectRef> => {
  const project = await ensureProjectRow(config);
  const selectedTables = await ensureProjectModels(
    project.id,
    config.tables,
    config.projectName,
  );
  await ensureProjectSqlPairs(project.id, config.sqlPairs);
  await ensureProjectDeployment(project.id, selectedTables);
  return {
    id: project.id,
    key: config.key,
    name: config.projectName,
    tables: config.tables,
  };
};

export const ensureIntelligentReportsDemoProjects = async () => {
  if (!isDemoProjectEnabled()) return [];
  const ensured: DemoProjectRef[] = [];
  for (const config of DEMO_PROJECTS) {
    ensured.push(await ensureDemoProject(config));
  }
  return ensured;
};

export const ensureIntelligentReportsDemoProject = async () => {
  const projects = await ensureIntelligentReportsDemoProjects();
  return projects[0] || null;
};

export const INTELLIGENT_REPORTS_DEMO_PROJECT_NAMES = new Set(
  DEMO_PROJECTS.map((item) => item.projectName),
);
