import { mergeAskPlusSidebarSession } from './askPlusSidebarSessions';

describe('Ask+ sidebar session merge', () => {
  test('marks an existing session as running without changing order', () => {
    expect(
      mergeAskPlusSidebarSession(
        [
          { id: 'a', name: '会话 A' },
          { id: 'b', name: '会话 B' },
        ],
        {
          id: 'b',
          name: '会话 B',
          workStatus: 'RUNNING',
          isRunning: true,
        },
      ),
    ).toEqual([
      { id: 'a', name: '会话 A' },
      {
        id: 'b',
        name: '会话 B',
        workStatus: 'RUNNING',
        isRunning: true,
      },
    ]);
  });

  test('prepends a session that has not appeared in the remote list yet', () => {
    expect(
      mergeAskPlusSidebarSession([{ id: 'a', name: '会话 A' }], {
        id: 'c',
        name: '新会话',
        workStatus: 'RUNNING',
        isRunning: true,
      }),
    ).toEqual([
      {
        id: 'c',
        name: '新会话',
        workStatus: 'RUNNING',
        isRunning: true,
      },
      { id: 'a', name: '会话 A' },
    ]);
  });
});
