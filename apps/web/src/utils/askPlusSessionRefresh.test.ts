import { shouldPollAskPlusSessionsSoon } from './askPlusSessionRefresh';

describe('ask plus session refresh cadence', () => {
  test('polls quickly while any session is running or queued', () => {
    expect(
      shouldPollAskPlusSessionsSoon([
        { id: 'a', isRunning: false, workStatus: 'FINISHED' },
        { id: 'b', isRunning: true, workStatus: 'RUNNING' },
      ]),
    ).toBe(true);

    expect(
      shouldPollAskPlusSessionsSoon([{ id: 'c', workStatus: 'QUEUED' }]),
    ).toBe(true);
  });

  test('does not short-poll idle session lists', () => {
    expect(
      shouldPollAskPlusSessionsSoon([
        { id: 'a', isRunning: false, workStatus: 'FINISHED' },
      ]),
    ).toBe(false);
  });
});
