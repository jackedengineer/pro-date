import {
  actionResponseSchema,
  discoveryQuerySchema,
  discoveryResponseSchema,
  inboxQuerySchema,
  inboxResponseSchema,
  matchesResponseSchema,
  pullRequestReceiptResponseSchema,
  reportProfileSchema,
  respondPullRequestSchema,
  sendPullRequestSchema,
  userTargetSchema,
} from '@pro-date/contracts';
import { Router } from 'express';
import { z } from 'zod';

import type { CurrentUserRecord } from '../app.js';
import { ApiError, parseInput, viewerRoute, type RouterOptions } from '../http.js';
import type { DiscoveryService } from './discovery-service.js';

interface Options extends RouterOptions {
  service: DiscoveryService | undefined;
  findOrCreateCurrentUser: (subject: string) => Promise<CurrentUserRecord>;
}

const input = <T>(schema: z.ZodType<T>, value: unknown) =>
  parseInput(schema, value, 'Check your selection and try again.');
const saved = { data: { saved: true } };

export function createDiscoveryRouter(options: Options) {
  const router = Router();
  const route = viewerRoute(options);
  // Routes below run only after this guard has checked that the service exists.
  const service = options.service!;
  // Mount only on these resources so unrelated routes retain their own auth semantics.
  router.use(
    ['/discovery', '/pull-requests', '/matches', '/passes', '/blocks', '/reports'],
    async (request, response, next) => {
      const user = await options.findOrCreateCurrentUser(options.requireSubject(request));
      if (user.onboardingStatus !== 'COMPLETE' || user.onboardingStep !== 'COMPLETE')
        throw new ApiError(
          409,
          'ONBOARDING_STEP_REQUIRED',
          'Publish your profile before discovering people.',
        );
      if (options.service === undefined)
        throw new ApiError(
          503,
          'PROFILE_UNAVAILABLE',
          'Discovery is unavailable right now. Try again shortly.',
        );
      response.locals.viewerId = user.id;
      next();
    },
  );
  router.get(
    '/discovery',
    route(discoveryResponseSchema, async (viewer, { query }) =>
      service.browse(viewer, input(discoveryQuerySchema, query)),
    ),
  );
  router.get(
    '/pull-requests',
    route(inboxResponseSchema, async (viewer, { query }) =>
      service.inbox(viewer, input(inboxQuerySchema, query)),
    ),
  );
  router.get(
    '/matches',
    route(matchesResponseSchema, async (viewer, { query }) =>
      service.listMatches(viewer, input(inboxQuerySchema, query)),
    ),
  );
  router.post(
    '/pull-requests',
    route(pullRequestReceiptResponseSchema, async (viewer, { body }) => ({
      data: await service.send(viewer, input(sendPullRequestSchema, body)),
    })),
  );
  router.put(
    '/pull-requests/:id/response',
    route(pullRequestReceiptResponseSchema, async (viewer, { body, params }) => {
      const { decision } = input(respondPullRequestSchema, body);
      return { data: await service.respond(viewer, input(z.uuid(), params.id), decision) };
    }),
  );
  router.put(
    '/passes',
    route(actionResponseSchema, async (viewer, { body }) => {
      await service.pass(viewer, input(userTargetSchema, body).userId);
      return saved;
    }),
  );
  router.put(
    '/blocks',
    route(actionResponseSchema, async (viewer, { body }) => {
      await service.block(viewer, input(userTargetSchema, body).userId);
      return saved;
    }),
  );
  router.put(
    '/reports',
    route(actionResponseSchema, async (viewer, { body }) => {
      await service.report(viewer, input(reportProfileSchema, body));
      return saved;
    }),
  );
  return router;
}
