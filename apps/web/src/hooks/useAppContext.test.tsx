import { createAppContextLoader } from './useAppContext';

const createResponse = (status: number, body: any) =>
  ({
    status,
    json: () => Promise.resolve(body),
  }) as Response;

describe('app context loader', () => {
  test('deduplicates context requests and decodes telemetry key', async () => {
    const fetcher = jest.fn(() =>
      Promise.resolve(
        createResponse(200, {
          config: {
            isTelemetryEnabled: true,
            telemetryKey: Buffer.from('ph_key').toString('base64'),
            telemetryHost: 'https://posthog.example',
            userUUID: 'uuid-1',
          },
          currentProjectId: 1,
          permissions: { modules: ['ask'] },
          projects: [],
        }),
      ),
    );
    const loader = createAppContextLoader({
      fetcher: fetcher as any,
      now: () => 1000,
      ttlMs: 30000,
    });

    const first = loader.load();
    const second = loader.load();

    expect(first).toBe(second);
    await expect(first).resolves.toMatchObject({
      status: 200,
      body: {
        config: {
          telemetryKey: 'ph_key',
        },
      },
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  test('clear forces the next request to reload', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(
        createResponse(200, {
          config: { telemetryKey: Buffer.from('first').toString('base64') },
        }),
      )
      .mockResolvedValueOnce(
        createResponse(200, {
          config: { telemetryKey: Buffer.from('second').toString('base64') },
        }),
      );
    const loader = createAppContextLoader({
      fetcher: fetcher as any,
      now: () => 1000,
      ttlMs: 30000,
    });

    await expect(loader.load()).resolves.toMatchObject({
      body: { config: { telemetryKey: 'first' } },
    });
    loader.clear();
    await expect(loader.load()).resolves.toMatchObject({
      body: { config: { telemetryKey: 'second' } },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
