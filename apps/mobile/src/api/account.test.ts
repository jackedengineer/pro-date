import { ACCOUNT_DELETION_TIMEOUT_MS, deleteAccount } from './account';
import { reply, requestId, sent, signedIn } from './api-test-support';

describe('deleteAccount', () => {
  it("asks the server to delete the signed-in member's account", async () => {
    const api = signedIn(reply({ data: { deleted: true, signInRemoved: false }, requestId }));

    await expect(deleteAccount(api)).resolves.toEqual({ signInRemoved: false });
    const [url, init] = sent('DELETE', '');
    expect(api.fetchImplementation).toHaveBeenCalledWith(url, {
      ...init,
      signal: expect.any(AbortSignal) as unknown,
    });
  });

  it('never calls the server without a session', async () => {
    const api = { ...signedIn(), getToken: () => Promise.resolve(null) };

    await expect(deleteAccount(api)).rejects.toThrow('Your session expired.');
    expect(api.fetchImplementation).not.toHaveBeenCalled();
  });

  it('passes on the server’s reason, and rejects a reply it cannot read as success', async () => {
    const error = { code: 'ACCOUNT_DELETION_UNAVAILABLE', message: 'Try again shortly.' };

    await expect(deleteAccount(signedIn(reply({ error, requestId }, 503)))).rejects.toThrow(
      'Try again shortly.',
    );
    await expect(deleteAccount(signedIn(reply({ ok: true })))).rejects.toThrow(
      'unexpected response',
    );
  });

  it('gives up on a stalled request instead of leaving the button spinning', async () => {
    jest.useFakeTimers();
    try {
      const fetchImplementation: typeof fetch = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      const outcome = expect(deleteAccount({ ...signedIn(), fetchImplementation })).rejects.toThrow(
        'That took too long',
      );
      await jest.advanceTimersByTimeAsync(ACCOUNT_DELETION_TIMEOUT_MS);
      await outcome;
    } finally {
      jest.useRealTimers();
    }
  });
});
