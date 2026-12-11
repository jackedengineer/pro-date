import {
  actionResponseSchema,
  interactionChangesQuerySchema,
  interactionChangesResponseSchema,
  messageReactionResponseSchema,
  setMessageReactionSchema,
  chatCapabilitiesResponseSchema,
  messageContextQuerySchema,
  messageContextResponseSchema,
  conversationResponseSchema,
  conversationsResponseSchema,
  inboxQuerySchema,
  messageHistoryQuerySchema,
  messageHistoryResponseSchema,
  messageResponseSchema,
  sendMessageSchema,
} from '@pro-date/contracts';
import { Router } from 'express';
import { z } from 'zod';
import type { CurrentUserRecord } from '../app.js';
import { ApiError, parseInput, viewerRoute, type RouterOptions } from '../http.js';
import type { MessagingService } from './messaging-service.js';

const input = <T>(schema: z.ZodType<T>, value: unknown) =>
  parseInput(schema, value, 'Check your message and try again.');

export function createMessagingRouter(
  options: RouterOptions & {
    service: MessagingService | undefined;
    findCurrentUser: (subject: string) => Promise<CurrentUserRecord | null>;
  },
) {
  const router = Router();
  const route = viewerRoute(options);
  // Routes below run only after this guard has checked that the service exists.
  const service = options.service!;
  router.use('/conversations', async (request, response, next) => {
    const viewer = await options.findCurrentUser(options.requireSubject(request));
    if (viewer === null || viewer.onboardingStatus !== 'COMPLETE')
      throw new ApiError(
        409,
        'ONBOARDING_STEP_REQUIRED',
        'Publish your profile before starting a conversation.',
      );
    if (options.service === undefined)
      throw new ApiError(
        503,
        'PROFILE_UNAVAILABLE',
        'Messaging is unavailable right now. Try again shortly.',
      );
    response.locals.viewerId = viewer.id;
    next();
  });
  router.get(
    '/conversations',
    route(conversationsResponseSchema, async (viewer, { query }) =>
      service.conversations(viewer, input(inboxQuerySchema, query)),
    ),
  );
  router.get(
    '/conversations/:id',
    route(conversationResponseSchema, async (viewer, { params }) => ({
      data: await service.conversation(viewer, input(z.uuid(), params.id)),
    })),
  );
  router.get(
    '/conversations/:id/capabilities',
    route(chatCapabilitiesResponseSchema, async (viewer, { params }) => ({
      data: await service.capabilities(viewer, input(z.uuid(), params.id)),
    })),
  );
  router.get(
    '/conversations/:id/message-context',
    route(messageContextResponseSchema, async (viewer, { params, query }) =>
      service.contexts(
        viewer,
        input(z.uuid(), params.id),
        input(messageContextQuerySchema, query).ids,
      ),
    ),
  );
  router.get(
    '/conversations/:id/interaction-changes',
    route(interactionChangesResponseSchema, async (viewer, { params, query }) =>
      service.interactionChanges(
        viewer,
        input(z.uuid(), params.id),
        input(interactionChangesQuerySchema, query),
      ),
    ),
  );
  router.put(
    '/conversations/:id/messages/:messageId/reaction',
    route(messageReactionResponseSchema, async (viewer, { body, params }) => ({
      data: await service.setReaction(
        viewer,
        input(z.uuid(), params.id),
        input(z.uuid(), params.messageId),
        input(setMessageReactionSchema, body),
      ),
    })),
  );
  router.get(
    '/conversations/:id/messages',
    route(messageHistoryResponseSchema, async (viewer, { params, query }) =>
      service.history(viewer, input(z.uuid(), params.id), input(messageHistoryQuerySchema, query)),
    ),
  );
  router.post(
    '/conversations/:id/messages',
    route(messageResponseSchema, async (viewer, { body, params }) => ({
      data: await service.send(viewer, input(z.uuid(), params.id), input(sendMessageSchema, body)),
    })),
  );
  router.delete(
    '/conversations/:id',
    route(actionResponseSchema, async (viewer, { params }) => {
      await service.unmatch(viewer, input(z.uuid(), params.id));
      return { data: { saved: true } };
    }),
  );
  return router;
}
