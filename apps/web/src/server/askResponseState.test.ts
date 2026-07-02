import {
  buildAskTaskRerunPatch,
  buildSqlChangePatch,
  hasSqlChanged,
  isEmptyResponseArtifact,
  isPendingThreadResponseForQuestion,
} from './askResponseState';

describe('ask response state', () => {
  test('normalizes whitespace when comparing SQL', () => {
    expect(
      hasSqlChanged('select  *\nfrom orders', 'select * from orders'),
    ).toBe(false);
    expect(
      hasSqlChanged('select *\nfrom orders', ' select * from orders '),
    ).toBe(false);
    expect(
      hasSqlChanged('select * from orders', 'select count(*) from orders'),
    ).toBe(true);
  });

  test('clears stale derived artifacts when SQL changes', () => {
    expect(
      buildSqlChangePatch(
        {
          sql: 'select * from orders',
          viewId: 10,
          answerDetail: { status: 'FINISHED', content: '旧回答' } as any,
          breakdownDetail: { status: 'FINISHED', steps: [] } as any,
          chartDetail: { status: 'FINISHED', chartSchema: {} } as any,
        },
        'select count(*) from orders',
      ),
    ).toEqual({
      sql: 'select count(*) from orders',
      viewId: null,
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
    });
  });

  test('keeps derived artifacts when SQL only changes formatting', () => {
    expect(
      buildSqlChangePatch(
        {
          sql: 'select *\nfrom orders',
          viewId: 10,
          answerDetail: { status: 'FINISHED', content: '旧回答' } as any,
          breakdownDetail: { status: 'FINISHED', steps: [] } as any,
          chartDetail: { status: 'FINISHED', chartSchema: {} } as any,
        },
        ' select * from orders ',
      ),
    ).toEqual({
      sql: ' select * from orders ',
    });
  });

  test('clears all derived response state when rerunning an Ask task', () => {
    expect(buildAskTaskRerunPatch(12)).toEqual({
      sql: null,
      viewId: null,
      answerDetail: null,
      breakdownDetail: null,
      chartDetail: null,
      adjustment: null,
      askingTaskId: 12,
    });
  });

  test('treats nullish and empty object response artifacts as empty', () => {
    expect(isEmptyResponseArtifact(null)).toBe(true);
    expect(isEmptyResponseArtifact(undefined)).toBe(true);
    expect(isEmptyResponseArtifact({})).toBe(true);
    expect(isEmptyResponseArtifact({ status: 'FINISHED' })).toBe(false);
    expect(isEmptyResponseArtifact({ content: '已回答' })).toBe(false);
  });

  test('detects pending thread responses across empty artifact shapes', () => {
    expect(
      isPendingThreadResponseForQuestion(
        {
          question: '你好',
          askingTaskId: null,
          sql: '',
          answerDetail: {},
          breakdownDetail: null,
          chartDetail: undefined,
        } as any,
        ' 你好 ',
      ),
    ).toBe(true);

    expect(
      isPendingThreadResponseForQuestion(
        {
          question: '你好',
          askingTaskId: 12,
          answerDetail: {},
        } as any,
        '你好',
      ),
    ).toBe(false);
    expect(
      isPendingThreadResponseForQuestion(
        {
          question: '你好',
          answerDetail: { status: 'FINISHED' },
        } as any,
        '你好',
      ),
    ).toBe(false);
  });
});
