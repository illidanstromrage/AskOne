import { shouldPollAskPlusMessages } from './askPlusMessagePolling';

describe('Ask+ message polling', () => {
  test('polls while a message submit is still in flight once a processing bubble exists', () => {
    expect(
      shouldPollAskPlusMessages({ hasProcessing: true, sending: true }),
    ).toBe(true);
  });

  test('polls after the server-side processing message exists', () => {
    expect(
      shouldPollAskPlusMessages({ hasProcessing: true, sending: false }),
    ).toBe(true);
  });

  test('does not poll after processing has finished', () => {
    expect(
      shouldPollAskPlusMessages({ hasProcessing: false, sending: false }),
    ).toBe(false);
  });
});
