import {
  applyRowFiltersToSql,
  materializeRowFilterPredicate,
  summarizeDataAccessPolicyReadiness,
  validateDataAccessPolicyConfig,
} from './dataAccessPolicy';

const manifest = {
  models: [
    {
      name: 'orders',
      columns: [{ name: 'region' }],
    },
  ],
};

const models = [
  {
    id: 10,
    referenceName: 'orders',
    displayName: '订单',
    sourceTableName: 'dw.orders',
  },
];

describe('data access row filter rewrite', () => {
  test('substitutes user variables as SQL literals', () => {
    expect(
      materializeRowFilterPredicate(
        'owner_email = ${user.email} AND role IN (${user.roles})',
        { email: "a'b@example.com", roles: ['analyst', 'viewer'] },
      ),
    ).toBe(
      "owner_email = 'a''b@example.com' AND role IN ('analyst', 'viewer')",
    );
  });

  test('rejects unsafe predicates', () => {
    expect(() =>
      materializeRowFilterPredicate('region = 1; drop table orders', {}),
    ).toThrow('不安全');
  });

  test('rejects unsupported user variable paths before saving policy', () => {
    expect(() =>
      validateDataAccessPolicyConfig({
        rowFilters: [
          { modelKey: 'orders', predicate: 'region = ${user.region}' },
        ],
      }),
    ).toThrow('不支持的用户变量');
  });

  test('allows supported attribute variables in saved row filters', () => {
    expect(
      validateDataAccessPolicyConfig({
        rowFilters: [
          { modelKey: 'orders', predicate: 'region = ${attr.region}' },
        ],
      }).rowFilters,
    ).toEqual([{ modelKey: 'orders', predicate: 'region = ${attr.region}' }]);
  });

  test('wraps a matching model relation before query execution', () => {
    const rewritten = applyRowFiltersToSql({
      sql: 'SELECT count(*) FROM orders WHERE amount > 0',
      rowFilters: [
        { modelKey: 'orders', predicate: 'region = ${attr.region}' },
      ],
      models,
      manifest,
      userContext: { attributes: { region: '华东' } },
    });

    expect(rewritten.rewritten).toBe(true);
    expect(rewritten.appliedFilters).toHaveLength(1);
    expect(rewritten.sql).toBe(
      "SELECT count(*) FROM (SELECT * FROM orders WHERE region = '华东') orders WHERE amount > 0",
    );
  });

  test('preserves explicit join aliases', () => {
    const rewritten = applyRowFiltersToSql({
      sql: 'SELECT o.id FROM customers c JOIN orders AS o ON c.id = o.customer_id',
      rowFilters: [{ modelKey: '10', predicate: 'tenant_id = ${user.id}' }],
      models,
      manifest,
      userContext: { userId: 'u-1' },
    });

    expect(rewritten.sql).toContain(
      "JOIN (SELECT * FROM orders WHERE tenant_id = 'u-1') AS o ON",
    );
  });

  test('leaves SQL unchanged when filters do not match referenced models', () => {
    const rewritten = applyRowFiltersToSql({
      sql: 'SELECT * FROM customers',
      rowFilters: [
        { modelKey: 'orders', predicate: 'region = ${attr.region}' },
      ],
      models,
      manifest,
      userContext: { attributes: { region: '华东' } },
    });

    expect(rewritten.rewritten).toBe(false);
    expect(rewritten.sql).toBe('SELECT * FROM customers');
  });

  test('summarizes policy readiness with blockers and warnings', () => {
    const readiness = summarizeDataAccessPolicyReadiness(
      {
        roles: ['admin', 'analyst'],
        functionalModules: ['ask', 'dashboard'],
        modelAuthorizationMode: 'allowlist',
        defaultModelIds: ['10'],
        rowFilters: [
          { modelKey: 'orders', predicate: 'region = ${attr.region}' },
        ],
        columnMasks: [],
      },
      {
        modelCount: 3,
        memberCount: 2,
        sampleUserContext: { attributes: { region: '华东' } },
      },
    );

    expect(readiness.summary).toMatchObject({
      missing: 0,
      warnings: 1,
      ready: true,
      status: 'READY_WITH_WARNINGS',
      grade: 'B',
    });
    expect(
      readiness.checks.find((item) => item.key === 'column_masks'),
    ).toMatchObject({
      status: 'WARNING',
    });
  });

  test('marks unsafe predicates as missing readiness', () => {
    const readiness = summarizeDataAccessPolicyReadiness({
      roles: ['analyst'],
      functionalModules: ['ask'],
      modelAuthorizationMode: 'allowlist',
      defaultModelIds: ['10'],
      rowFilters: [
        { modelKey: 'orders', predicate: 'tenant_id = 1; drop table orders' },
      ],
    });

    expect(readiness.summary.ready).toBe(false);
    expect(
      readiness.checks.find((item) => item.key === 'predicate_safety'),
    ).toMatchObject({
      status: 'MISSING',
    });
  });
});
