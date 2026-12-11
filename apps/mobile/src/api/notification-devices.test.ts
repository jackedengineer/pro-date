import { apiBaseUrl, reply, signedIn } from './api-test-support';
import { createNotificationDevicesApi } from './notification-devices';

const id = '10000000-0000-4000-8000-000000000001';
const registration = {
  bindingSecret: 'a'.repeat(64),
  expectedVersion: 0,
  operationId: id,
  token: 'ExpoPushToken[test-token]',
  platform: 'ios' as const,
  projectId: id,
};
const receipt = { installationId: id, version: 1, isRegistered: true };
function setup(data: object = receipt) {
  const server = signedIn();
  server.fetchImplementation.mockImplementation(() =>
    Promise.resolve(reply({ data, requestId: id })),
  );
  return { ...server, ownerId: id, currentOwner: (): string | null => id };
}
describe('owner-bound device client', () => {
  it('uses write-only authenticated requests and preserves the stable operation', async () => {
    const server = setup();
    const api = createNotificationDevicesApi(server);
    await expect(api.register(id, registration)).resolves.toEqual(receipt);
    const calls = server.fetchImplementation.mock.calls as Parameters<typeof fetch>[];
    expect(calls[0]?.[0]).toBe(`${apiBaseUrl}/v1/notification-devices/${id}`);
    expect(calls[0]?.[1]?.body).toBe(JSON.stringify(registration));
    expect(calls[0]?.[1]?.method).toBe('PUT');
    const { bindingSecret, operationId } = registration;
    await api.revoke(id, { bindingSecret, operationId, expectedVersion: 1 });
    expect(calls[1]?.[1]?.method).toBe('DELETE');
  });
  it('does not fetch if the account changes while waiting for a session token', async () => {
    let current: string | null = id;
    const server = setup();
    const api = createNotificationDevicesApi({
      ...server,
      currentOwner: () => current,
      getToken: () => {
        current = null;
        return Promise.resolve('test');
      },
    });
    await expect(api.register(id, registration)).rejects.toThrow('session changed');
    expect(server.fetchImplementation).not.toHaveBeenCalled();
  });
  it('never describes an unknown registration outcome as a queued message', async () => {
    const server = setup();
    server.fetchImplementation.mockRejectedValue(new Error('Offline'));
    await expect(createNotificationDevicesApi(server).register(id, registration)).rejects.toThrow(
      'Couldn’t confirm this device change',
    );
  });
  it('rejects responses containing a token or proof instead of a minimized receipt', async () => {
    const api = createNotificationDevicesApi(setup({ ...receipt, token: 'private' }));
    await expect(api.register(id, registration)).rejects.toThrow('unexpected response');
  });
});
