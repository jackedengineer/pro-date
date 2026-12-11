import {
  notificationDeviceResponseSchema,
  type NotificationDeviceRegister,
  type NotificationDeviceRevoke,
} from '@pro-date/contracts';
import { ApiRequestError, createDataClient, type HttpClientOptions } from './http-client';

/** Create with the authenticated owner's token callback; never share across sessions. */
export function createNotificationDevicesApi(
  options: HttpClientOptions & { ownerId: string; currentOwner: () => string | null },
) {
  const assertOwner = () => {
    if (options.currentOwner() !== options.ownerId)
      throw new ApiRequestError(
        'Notification session changed. Reopen settings in your current account.',
        401,
        'SESSION_CHANGED',
        false,
      );
  };
  const getToken = async () => {
    assertOwner();
    const token = await options.getToken();
    assertOwner();
    return token;
  };
  const request = createDataClient(
    { ...options, getToken },
    'Couldn’t confirm this device change. Reconnect to retry the same operation.',
  );
  const send =
    <Input>(method: 'PUT' | 'DELETE') =>
    (installationId: string, input: Input, signal?: AbortSignal) =>
      request(
        `/v1/notification-devices/${encodeURIComponent(installationId)}`,
        notificationDeviceResponseSchema,
        { method, body: JSON.stringify(input), signal },
      );
  return {
    register: send<NotificationDeviceRegister>('PUT'),
    revoke: send<NotificationDeviceRevoke>('DELETE'),
  };
}
export type NotificationDevicesApi = ReturnType<typeof createNotificationDevicesApi>;
