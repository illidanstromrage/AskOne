import {
  buildGooseRuntimeRecoveryPackage,
  formatGooseRuntimeRecoveryPrompt,
} from './recoveryPackage';

describe('goose platform recovery package', () => {
  test('keeps platform history and files as source of truth after runtime recycle', () => {
    const pkg = buildGooseRuntimeRecoveryPackage({
      session: {
        id: 'apx_1',
        project_id: 23,
        user_id: 'u1',
        user_email: 'analyst@example.com',
        goose_session_id: 'goose_1',
        goose_runtime_key: 'user-u1-project-23',
        runtime_status: 'NATIVE_GOOSE_RUNNING',
      },
      history: [
        {
          id: 'm1',
          role: 'user',
          content: '分析这个文件',
          artifacts: {
            attachments: [
              {
                id: 'att_1',
                artifactId: 'art_input',
                filename: 'sales.xlsx',
                mimeType: 'application/vnd.ms-excel',
                size: 1200,
                contentBase64: 'must-not-leak',
              },
            ],
          },
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '已生成结果',
          artifacts: {
            status: 'FINISHED',
            sql: 'select * from sales limit 10',
            artifacts: [
              {
                id: 'art_output',
                filename: 'result.csv',
                mimeType: 'text/csv',
                size: 42,
              },
            ],
          },
        },
      ],
    });

    expect(pkg).toMatchObject({
      schemaVersion: 1,
      sourceOfTruth: 'platform',
      session: {
        id: 'apx_1',
        projectId: 23,
        userId: 'u1',
        gooseSessionId: 'goose_1',
        runtimeKey: 'user-u1-project-23',
      },
      stores: {
        messages: 'ask_plus_message',
        artifacts: 'artifact',
        executions: 'ask_execution',
        toolLogs: 'tool_execution_log',
      },
      restorePlan: [
        'try_load_goose_session',
        'reconstruct_prompt_from_platform_history',
        'hydrate_platform_artifacts',
      ],
    });
    expect(pkg.files.inputAttachments).toEqual([
      expect.objectContaining({
        artifactId: 'art_input',
        filename: 'sales.xlsx',
      }),
    ]);
    expect(pkg.files.outputArtifacts).toEqual([
      expect.objectContaining({
        artifactId: 'art_output',
        filename: 'result.csv',
      }),
    ]);
    expect(JSON.stringify(pkg)).not.toContain('must-not-leak');
  });

  test('falls back to platform reconstruction when Goose native session is gone', () => {
    const pkg = buildGooseRuntimeRecoveryPackage({
      session: {
        id: 'apx_2',
        project_id: 23,
        user_id: 'u1',
        user_email: 'analyst@example.com',
        goose_session_id: null,
        goose_runtime_key: 'user-u1-project-23',
      },
      history: [{ id: 'm1', role: 'user', content: '继续分析' }],
    });

    expect(pkg.session.gooseSessionId).toBeNull();
    expect(pkg.restorePlan).toEqual([
      'reconstruct_prompt_from_platform_history',
      'hydrate_platform_artifacts',
    ]);
  });

  test('summarizes structured SQL results and result cards for runtime recovery', () => {
    const pkg = buildGooseRuntimeRecoveryPackage({
      session: {
        id: 'apx_result',
        project_id: 23,
        user_id: 'u1',
      },
      history: [
        {
          id: 'm_result',
          role: 'assistant',
          content: '已生成结果卡片',
          artifacts: {
            status: 'FINISHED',
            sql: 'select trade_date, close_price from daily_prices limit 4',
            sqlResult: {
              data: {
                columns: [{ name: 'trade_date' }, { name: 'close_price' }],
                records: [
                  { trade_date: '2026-06-01', close_price: 101.2 },
                  { trade_date: '2026-06-02', close_price: 102.4 },
                  { trade_date: '2026-06-03', close_price: 103.5 },
                  { trade_date: '2026-06-04', close_price: 104.7 },
                ],
                rowCount: { returned: 4, total: 88 },
                executedSql:
                  'select trade_date, close_price from daily_prices limit 4',
              },
            },
            chartType: 'LINE',
            chartSchema: {
              mark: 'line',
              encoding: {
                x: { field: 'trade_date', type: 'temporal' },
                y: { field: 'close_price', type: 'quantitative' },
              },
            },
          },
        },
      ],
    });

    expect(pkg.results.structuredOutputs).toEqual([
      expect.objectContaining({
        messageId: 'm_result',
        status: 'FINISHED',
        sql: 'select trade_date, close_price from daily_prices limit 4',
        sqlResult: {
          columns: ['trade_date', 'close_price'],
          returnedRows: 4,
          totalRows: 88,
          sampleRecords: [
            { trade_date: '2026-06-01', close_price: 101.2 },
            { trade_date: '2026-06-02', close_price: 102.4 },
            { trade_date: '2026-06-03', close_price: 103.5 },
          ],
          executedSql:
            'select trade_date, close_price from daily_prices limit 4',
        },
        chart: {
          type: 'LINE',
          schema: {
            mark: 'line',
            encoding: {
              x: { field: 'trade_date', type: 'temporal' },
              y: { field: 'close_price', type: 'quantitative' },
            },
          },
        },
      }),
    ]);
    expect(JSON.stringify(pkg)).not.toContain('2026-06-04');
  });

  test('formats a compact prompt with platform file refs and without payload bodies', () => {
    const pkg = buildGooseRuntimeRecoveryPackage({
      session: {
        id: 'apx_3',
        project_id: 23,
        user_id: 'u1',
        goose_session_id: 'goose_3',
        goose_runtime_key: 'user-u1-project-23',
      },
      history: [
        {
          id: 'm1',
          role: 'user',
          content: '继续分析附件',
          artifacts: {
            attachments: [
              {
                id: 'att_1',
                artifactId: 'art_input',
                filename: 'sales.xlsx',
                mimeType: 'application/vnd.ms-excel',
                size: 1200,
                contentBase64: 'must-not-leak',
              },
            ],
          },
        },
        {
          id: 'm2',
          role: 'assistant',
          content: '已生成结果',
          artifacts: {
            artifacts: [
              {
                id: 'art_output',
                filename: 'result.csv',
                mimeType: 'text/csv',
              },
            ],
          },
        },
      ],
    });

    const prompt = formatGooseRuntimeRecoveryPrompt(pkg);

    expect(prompt).toContain('AskOne 平台恢复包');
    expect(prompt).toContain('"sourceOfTruth": "platform"');
    expect(prompt).toContain('"runtimeKey": "user-u1-project-23"');
    expect(prompt).toContain('"inputAttachments"');
    expect(prompt).toContain('"artifactId": "art_input"');
    expect(prompt).toContain('"outputArtifacts"');
    expect(prompt).toContain('"artifactId": "art_output"');
    expect(prompt).not.toContain('must-not-leak');
  });

  test('formats structured outputs in the recovery prompt', () => {
    const pkg = buildGooseRuntimeRecoveryPackage({
      session: {
        id: 'apx_4',
        project_id: 23,
        user_id: 'u1',
      },
      history: [
        {
          id: 'm_chart',
          role: 'assistant',
          content: '趋势图已生成',
          artifacts: {
            sql: 'select day, revenue from daily_revenue',
            sqlResult: {
              data: {
                columns: ['day', 'revenue'],
                records: [{ day: '2026-06-01', revenue: 12 }],
              },
            },
            chartType: 'BAR',
            chartSchema: { mark: 'bar' },
          },
        },
      ],
    });

    const prompt = formatGooseRuntimeRecoveryPrompt(pkg);

    expect(prompt).toContain('"structuredOutputs"');
    expect(prompt).toContain('"messageId": "m_chart"');
    expect(prompt).toContain('"columns"');
    expect(prompt).toContain('"chart"');
    expect(prompt).toContain('"mark": "bar"');
  });
});
