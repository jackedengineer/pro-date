import {
  notificationSettingsPatchSchema,
  notificationSettingsResponseSchema,
  conversationNotificationPatchSchema,
  conversationNotificationResponseSchema,
  notificationDeviceRegisterSchema,
  notificationDeviceRevokeSchema,
  notificationDeviceResponseSchema,
} from '@pro-date/contracts';
import type {
  NotificationPreferencesRepository,
  NotificationDeviceRepository,
} from '@pro-date/database';
import { Router } from 'express';
import { z } from 'zod';
import type { CurrentUserRecord } from '../app.js';
import { ApiError, parseInput, viewerRoute, type RouterOptions } from '../http.js';

export interface NotificationPreferencesOptions {
  repository: NotificationPreferencesRepository;
  enabled: boolean;
  deliveryEnabled?: boolean;
}
export interface NotificationDevicesOptions {
  repository: NotificationDeviceRepository;
  enabled: boolean;
  projectId: string | null;
}

const input = <T>(schema: z.ZodType<T>, value: unknown) =>
  parseInput(schema, value, 'Check your notification settings and try again.');
const unavailable = (message = 'Push setup is pending. Messaging still works.') =>
  new ApiError(503, 'NOTIFICATIONS_UNAVAILABLE', message);

export function createNotificationRouter(
  options: RouterOptions & {
    preferences: NotificationPreferencesOptions | undefined;
    devices: NotificationDevicesOptions | undefined;
    findCurrentUser: (subject: string) => Promise<CurrentUserRecord | null>;
  },
) {
  const router = Router();
  const route = viewerRoute(options);
  const isAvailable = options.preferences?.enabled === true;
  // Configured handoff capability, not a worker health check or a delivery guarantee.
  const capabilities = {
    isAvailable,
    isDeliveryReady: isAvailable && options.preferences?.deliveryEnabled === true,
  };
  const paths = ['/notification-settings', '/conversations/:id/notification-preference'];
  const devicePath = '/notification-devices/:installationId';
  router.use([...paths, devicePath], async (request, response, next) => {
    const viewer = await options.findCurrentUser(options.requireSubject(request));
    if (viewer === null || viewer.onboardingStatus !== 'COMPLETE')
      throw new ApiError(
        409,
        'ONBOARDING_STEP_REQUIRED',
        'Publish your profile before changing chat notifications.',
      );
    response.locals.viewerId = viewer.id;
    next();
  });
  router.use(devicePath, (_request, _response, next) => {
    if (options.devices?.enabled !== true) throw unavailable();
    next();
  });
  router.put(
    devicePath,
    route(notificationDeviceResponseSchema, async (viewer, { body, params }) => {
      const { projectId, repository } = options.devices!;
      if (projectId === null) throw unavailable('Push project setup is pending.');
      const installationId = input(z.uuid(), params.installationId);
      const registration = input(notificationDeviceRegisterSchema, body);
      if (registration.projectId !== projectId)
        throw new ApiError(
          422,
          'VALIDATION_ERROR',
          'Check this build’s push project configuration.',
        );
      return { data: await repository.register(viewer, installationId, registration) };
    }),
  );
  router.delete(
    devicePath,
    route(notificationDeviceResponseSchema, async (viewer, { body, params }) => ({
      data: await options.devices!.repository.revoke(
        viewer,
        input(z.uuid(), params.installationId),
        input(notificationDeviceRevokeSchema, body),
      ),
    })),
  );
  const repository = () => options.preferences!.repository;
  // Capability reads work even before migration; mutating/chat-specific routes fail closed.
  router.get(
    '/notification-settings',
    route(notificationSettingsResponseSchema, async (viewer) => {
      const state = isAvailable
        ? await repository().settings(viewer)
        : { isPaused: false, revision: 0 };
      return { data: { ...state, ...capabilities } };
    }),
  );
  router.use(paths, (_request, _response, next) => {
    if (!isAvailable) throw unavailable();
    next();
  });
  router.patch(
    '/notification-settings',
    route(notificationSettingsResponseSchema, async (viewer, { body }) => {
      const { isPaused } = input(notificationSettingsPatchSchema, body);
      return { data: { ...(await repository().saveSettings(viewer, isPaused)), ...capabilities } };
    }),
  );
  router.get(
    '/conversations/:id/notification-preference',
    route(conversationNotificationResponseSchema, async (viewer, { params }) => {
      const conversationId = input(z.uuid(), params.id);
      const state = await repository().conversation(viewer, conversationId);
      return { data: { ...state, conversationId, ...capabilities } };
    }),
  );
  router.patch(
    '/conversations/:id/notification-preference',
    route(conversationNotificationResponseSchema, async (viewer, { body, params }) => {
      const conversationId = input(z.uuid(), params.id);
      const { isEnabled } = input(conversationNotificationPatchSchema, body);
      const state = await repository().saveConversation(viewer, conversationId, isEnabled);
      return { data: { ...state, conversationId, ...capabilities } };
    }),
  );
  return router;
}
