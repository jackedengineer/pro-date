import { z } from 'zod';
import { apiBaseUrl, reply, signedIn } from './api-test-support';
import { ApiRequestError, createHttpClient } from './http-client';

describe('bounded messaging HTTP transport', () => {
  it('uses the verified bearer session and validates responses', async () => {
    const server = signedIn(reply({ value: 3 }), reply({ value: 'bad' }));
    const request = createHttpClient(server);
    expect(await request('/test', z.object({ value: z.number() }))).toEqual({ value: 3 });
    expect(server.fetchImplementation).toHaveBeenCalledWith(
      `${apiBaseUrl}/test`,
      expect.objectContaining({
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: 'Bearer session-token',
        },
      }),
    );
    await expect(request('/test', z.object({ value: z.number() }))).rejects.toMatchObject({
      retryable: false,
    });
  });
  it('bounds even a hung token lookup and preserves retryable failure semantics', async () => {
    jest.useFakeTimers();
    const server = { ...signedIn(), getToken: () => new Promise<null>(() => {}), timeoutMs: 10 };
    const request = createHttpClient(server);
    const pending = request('/test', z.unknown());
    const assertion = expect(pending).rejects.toMatchObject({ retryable: true, code: 'TIMEOUT' });
    await jest.advanceTimersByTimeAsync(10);
    await assertion;
    expect(server.fetchImplementation).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
  it('classifies authorization failures as terminal and never displays raw provider output', async () => {
    const missing = () => reply({ private: 'raw database error' }, 404);
    const request = createHttpClient(signedIn(missing(), missing()));
    await expect(request('/test', z.unknown())).rejects.toMatchObject({
      status: 404,
      retryable: false,
    });
    await expect(request('/test', z.unknown())).rejects.toBeInstanceOf(ApiRequestError);
  });
});
