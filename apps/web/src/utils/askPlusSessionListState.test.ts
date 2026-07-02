import { mergeAskPlusSessionWorkState } from './askPlusSessionListState';

describe('Ask+ session list work state', () => {
  test('marks sessions with running executions as running', () => {
    const [session] = mergeAskPlusSessionWorkState(
      [{ id: 'apx_1', status: 'ACTIVE' }],
      [{ ask_plus_session_id: 'apx_1', status: 'RUNNING' }],
      [],
    );

    expect(session.executionStatus).toBe('RUNNING');
    expect(session.workStatus).toBe('RUNNING');
    expect(session.hasProcessingMessage).toBe(false);
  });

  test('marks sessions with processing assistant messages as running', () => {
    const [session] = mergeAskPlusSessionWorkState(
      [{ id: 'apx_2', status: 'ACTIVE' }],
      [],
      [{ session_id: 'apx_2' }],
    );

    expect(session.workStatus).toBe('RUNNING');
    expect(session.hasProcessingMessage).toBe(true);
  });
});
