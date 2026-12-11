import {
  conversationNotificationResponseSchema,
  notificationSettingsResponseSchema,
} from '@pro-date/contracts';
import { createDataClient, type HttpClientOptions } from './http-client';

export function createNotificationsApi(options: HttpClientOptions) {
  const request = createDataClient(
    options,
    'Couldn’t confirm this setting. Go online and refresh before retrying.',
  );
  const settings = '/v1/notification-settings';
  const preference = (id: string) =>
    `/v1/conversations/${encodeURIComponent(id)}/notification-preference`;
  return {
    settings: (signal?: AbortSignal) =>
      request(settings, notificationSettingsResponseSchema, { signal }),
    saveSettings: (isPaused: boolean, signal?: AbortSignal) =>
      request(settings, notificationSettingsResponseSchema, {
        method: 'PATCH',
        body: JSON.stringify({ isPaused }),
        signal,
      }),
    conversation: (id: string, signal?: AbortSignal) =>
      request(preference(id), conversationNotificationResponseSchema, { signal }),
    saveConversation: (id: string, isEnabled: boolean, signal?: AbortSignal) =>
      request(preference(id), conversationNotificationResponseSchema, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled }),
        signal,
      }),
  };
}
export type NotificationsApi = ReturnType<typeof createNotificationsApi>;
