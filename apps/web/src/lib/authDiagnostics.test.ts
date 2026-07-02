import { buildAuthDiagnosticEvent, logAuthDiagnostic } from './authDiagnostics';

describe('auth diagnostics', () => {
  test('builds structured login diagnostics without sensitive values', () => {
    const event = buildAuthDiagnosticEvent({
      action: 'login',
      status: 'failed',
      email: ' analyst@example.com ',
      reason: 'invalid_credentials',
      req: {
        method: 'POST',
        url: '/api/auth/login',
        headers: {
          host: 'askone.example.com',
          'x-forwarded-proto': 'https',
          'x-request-id': 'req_1',
          'user-agent': 'browser',
        },
        cookies: {
          askone_session: 'secret-session',
          csrf: 'secret-csrf',
        },
      } as any,
      metadata: {
        password: 'should-not-log',
        token: 'should-not-log',
        safe: 'ok',
      },
    });

    const json = JSON.stringify(event);
    expect(event.requestId).toBe('req_1');
    expect(event.email).toBe('analyst@example.com');
    expect(event.cookies).toEqual(['askone_session', 'csrf']);
    expect(event.metadata).toEqual({
      password: '[REDACTED]',
      token: '[REDACTED]',
      safe: 'ok',
    });
    expect(json).not.toContain('should-not-log');
    expect(json).not.toContain('secret-session');
  });

  test('writes failed auth events to warn and successful auth events to info', () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const infoSpy = jest.spyOn(console, 'info').mockImplementation(() => {});

    logAuthDiagnostic({
      action: 'login',
      status: 'failed',
      email: 'a@example.com',
      reason: 'invalid_credentials',
    });
    logAuthDiagnostic({
      action: 'login',
      status: 'success',
      email: 'a@example.com',
    });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(infoSpy).toHaveBeenCalledTimes(1);

    warnSpy.mockRestore();
    infoSpy.mockRestore();
  });
});
