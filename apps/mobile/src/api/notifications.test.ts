import { apiBaseUrl, reply, signedIn } from './api-test-support';
import { createNotificationsApi } from './notifications';

const id = '10000000-0000-4000-8000-000000000001';
describe('notification settings client', () => {
  it('never describes failed preference changes as queued or safely persisted', async () => {
    const server = signedIn();
    server.fetchImplementation.mockRejectedValue(new Error('Offline'));
    await expect(createNotificationsApi(server).saveSettings(true)).rejects.toThrow(
      'Couldn’t confirm this setting. Go online and refresh before retrying.',
    );
  });
  it('uses authenticated desired-state requests and validates server readiness', async () => {
    const data = { isPaused: true, revision: 1, isAvailable: true, isDeliveryReady: false };
    const server = signedIn(reply({ data, requestId: id }));
    await expect(createNotificationsApi(server).saveSettings(true)).resolves.toMatchObject({
      isPaused: true,
      isDeliveryReady: false,
    });
    expect(server.fetchImplementation).toHaveBeenCalledWith(
      `${apiBaseUrl}/v1/notification-settings`,
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ isPaused: true }) }),
    );
    const [[, init]] = server.fetchImplementation.mock.calls as [Parameters<typeof fetch>];
    expect(init?.headers).toEqual({
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: 'Bearer session-token',
    });
  });
  it('does not fetch with an expired session or accept an unvalidated response', async () => {
    const server = signedIn(reply({ data: { isEnabled: 'yes', token: 'private' }, requestId: id }));
    const expired = createNotificationsApi({ ...server, getToken: () => Promise.resolve(null) });
    await expect(expired.settings()).rejects.toThrow('session expired');
    expect(server.fetchImplementation).not.toHaveBeenCalled();
    await expect(createNotificationsApi(server).conversation(id)).rejects.toThrow(
      'unexpected response',
    );
  });
});
