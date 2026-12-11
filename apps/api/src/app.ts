import { randomUUID } from 'node:crypto';

import type {
  ApiErrorDetail,
  ApiErrorResponse,
  AccountDeletionResponse,
  CurrentUserResponse,
  HeightUpdate,
  HealthResponse,
  IdentityUpdate,
  LocationUpdate,
  OnboardingStatus,
  OnboardingStep,
  PreferencesUpdate,
  ProfilePhotoListResponse,
  ProfilePhotoUploadIntentResponse,
  ProfilePromptListResponse,
  ProfileReviewResponse,
  ProfileResponse,
} from '@pro-date/contracts';
import {
  completeProfilePhotosRequestSchema,
  completeProfilePromptsRequestSchema,
  createProfilePhotoRequestSchema,
  isAtLeastAge,
  profilePhotoIdSchema,
  updateProfileRequestSchema,
} from '@pro-date/contracts';
import {
  DiscoveryError,
  ProfileIncompleteError,
  ProfilePhotoMinimumError,
} from '@pro-date/database';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Request, type RequestHandler } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import pinoHttp from 'pino-http';

import { createLogger, describeError } from './logger.js';
import { createDiscoveryRouter } from './discovery/discovery-routes.js';
import type { DiscoveryService } from './discovery/discovery-service.js';
import { createMessagingRouter } from './messaging/messaging-routes.js';
import type { MessagingService } from './messaging/messaging-service.js';
import {
  createNotificationRouter,
  type NotificationPreferencesOptions,
  type NotificationDevicesOptions,
} from './notifications/notification-routes.js';
import { ProfilePhotoProviderError } from './media/profile-photo-provider.js';
import {
  ProfilePhotoSlotConflictError,
  type ProfilePhotoService,
} from './media/profile-photo-service.js';
import type { ProfilePromptService } from './profile/profile-prompt-service.js';
import type { ProfilePublicationService } from './profile/profile-publication-service.js';
import type { AccountDeletionService } from './account/account-deletion-service.js';
import { ApiError, parseInput } from './http.js';
import { createRateLimiter, type RateLimit } from './rate-limiter.js';

type ReadinessStatus = 'up' | 'down';
type ReadinessChecks = Record<string, ReadinessStatus>;

const onboardingStepRank: Record<OnboardingStep, number> = {
  BIRTHDAY: 1,
  COMPLETE: 9,
  DETAILS: 5,
  IDENTITY: 2,
  LOCATION: 4,
  NAME: 0,
  PHOTOS: 6,
  PREFERENCES: 3,
  PROMPTS: 7,
  REVIEW: 8,
};

export interface CurrentUserRecord {
  id: string;
  onboardingStep: OnboardingStep;
  onboardingStatus: OnboardingStatus;
}

export type ProfileCheckpointRecord = ProfileResponse['data'];

type SaveProfileSection<T> = (userId: string, value: T) => Promise<ProfileCheckpointRecord>;

export interface ApiAppOptions {
  notificationPreferences?: NotificationPreferencesOptions;
  notificationDevices?: NotificationDevicesOptions;
  messagingService?: MessagingService;
  findCurrentUser?: (clerkSubject: string) => Promise<CurrentUserRecord | null>;
  discoveryService?: DiscoveryService;
  authenticationMiddleware?: RequestHandler;
  clock?: () => Date;
  findOrCreateCurrentUser?: (clerkSubject: string) => Promise<CurrentUserRecord>;
  logger?: Logger;
  /** Permanent account deletion. Absent in tests and partial configurations. */
  accountDeletionService?: AccountDeletionService;
  profilePhotoService?: ProfilePhotoService;
  profilePublicationService?: ProfilePublicationService;
  profilePromptService?: ProfilePromptService;
  readinessCheck?: () => Promise<ReadinessChecks>;
  requestId?: () => string;
  /** Per-member budget for signed Cloudinary upload intents. */
  uploadIntentLimit?: RateLimit;
  resolveClerkSubject?: (request: Request) => string | null;
  saveProfileDisplayName?: SaveProfileSection<string>;
  saveProfileBirthDate?: SaveProfileSection<string>;
  saveProfileHeight?: SaveProfileSection<HeightUpdate>;
  saveProfileIdentity?: SaveProfileSection<IdentityUpdate>;
  saveProfileLocation?: SaveProfileSection<LocationUpdate>;
  saveProfilePreferences?: SaveProfileSection<PreferencesUpdate>;
}

const profileFieldMessages: Record<string, string> = {
  displayName: 'Your name must be between 2 and 40 characters.',
  birthDate: 'Enter a valid birthday.',
  identity: 'Check your identity and pronoun details.',
  preferences: 'Choose who you want to meet and what you are looking for.',
  location: 'We could not use that location.',
  height: 'Choose a height between 120 and 230 cm.',
};

const missingSectionMessages = {
  BASICS: 'Complete your profile basics before publishing.',
  PHOTOS: 'Complete your profile photos before publishing.',
  PROMPTS: 'Complete your profile prompts before publishing.',
} as const;

const invalidProfile = (details: ApiErrorDetail[]) =>
  new ApiError(422, 'VALIDATION_ERROR', 'Check the highlighted profile fields.', details);

/** The rejection a client may see for a known failure, or null for an unexpected one. */
function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof DiscoveryError) return new ApiError(error.status, error.code, error.message);
  if (error instanceof ProfilePhotoProviderError)
    return new ApiError(
      422,
      'VALIDATION_ERROR',
      error.code === 'INVALID_UPLOAD_PROOF'
        ? 'We could not verify that upload.'
        : 'Use a JPEG photo under 10 MB with both edges at least 600 px.',
    );
  if (error instanceof ProfilePhotoMinimumError)
    return new ApiError(
      409,
      'PROFILE_PHOTOS_REQUIRED',
      'Your live profile needs at least four photos. Add another before removing this one.',
    );
  if (error instanceof ProfilePhotoSlotConflictError)
    return new ApiError(
      409,
      'CONFLICT',
      'That photo slot changed. Reload your draft and try again.',
    );
  if (error instanceof ProfileIncompleteError)
    return new ApiError(
      409,
      'PROFILE_INCOMPLETE',
      'Complete the missing profile sections before publishing.',
      error.missingSections.map((section) => ({
        code: 'missing_section',
        message: missingSectionMessages[section],
        path: section,
      })),
    );
  // body-parser's known errors are client rejections, not server faults.
  // https://expressjs.com/en/resources/middleware/body-parser.html#request-entity-too-large
  const type = typeof error === 'object' && error !== null && 'type' in error ? error.type : null;
  if (type === 'entity.too.large')
    return new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
  if (type === 'entity.parse.failed')
    return new ApiError(400, 'MALFORMED_JSON', 'The request body must contain valid JSON.');
  return null;
}

function getRequestId(request: Request): string {
  if (typeof request.id === 'string') return request.id;
  if (typeof request.id === 'number') return request.id.toString();
  throw new TypeError('Request ID must be a string or number.');
}

function requireStep(user: CurrentUserRecord, step: OnboardingStep) {
  if (onboardingStepRank[user.onboardingStep] < onboardingStepRank[step])
    throw new ApiError(
      409,
      'ONBOARDING_STEP_REQUIRED',
      'Complete the earlier profile steps first.',
    );
}

/** Enough for a full profile plus retries; each intent is a signed, billable upload slot. */
const defaultUploadIntentLimit: RateLimit = { burst: 12, refillPerMinute: 2 };

export function createApiApp(options: ApiAppOptions = {}) {
  const clock = options.clock ?? (() => new Date());
  const uploadIntents = createRateLimiter(
    options.uploadIntentLimit ?? defaultUploadIntentLimit,
    () => clock().getTime(),
  );
  const findOrCreateCurrentUser =
    options.findOrCreateCurrentUser ??
    (() => Promise.reject(new Error('Current-user persistence is not configured.')));
  const logger = options.logger ?? createLogger();
  const readinessCheck = options.readinessCheck ?? (() => Promise.resolve({ application: 'up' }));
  const requestId = options.requestId ?? randomUUID;
  const app = express();

  const requireSubject = (request: Request) => {
    const subject = options.resolveClerkSubject?.(request);
    if (!subject) throw new ApiError(401, 'UNAUTHORIZED', 'Authentication is required.');
    return subject;
  };

  /** The signed-in member, once they have reached `step` and the service behind a route exists. */
  async function authorize<S>(
    request: Request,
    step: OnboardingStep,
    service: S | undefined,
    unavailable: { code: string; message: string },
  ) {
    const user = await findOrCreateCurrentUser(requireSubject(request));
    requireStep(user, step);
    if (service === undefined) throw new ApiError(503, unavailable.code, unavailable.message);
    return { user, service };
  }
  const photoAccess = (request: Request) =>
    authorize(request, 'PHOTOS', options.profilePhotoService, {
      code: 'MEDIA_UNAVAILABLE',
      message: 'Photo uploads are not configured yet.',
    });
  const promptAccess = (request: Request) =>
    authorize(request, 'PROMPTS', options.profilePromptService, {
      code: 'PROFILE_UNAVAILABLE',
      message: 'Profile prompts are not configured yet.',
    });
  const publicationAccess = (request: Request) =>
    authorize(request, 'REVIEW', options.profilePublicationService, {
      code: 'PROFILE_UNAVAILABLE',
      message: 'Profile review is not configured yet.',
    });

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: false }));
  app.use(pinoHttp({ genReqId: () => requestId(), logger }));
  app.use((request, response, next) => {
    response.setHeader('x-request-id', getRequestId(request));
    next();
  });
  app.use(express.json({ limit: '100kb' }));

  if (options.authenticationMiddleware !== undefined) {
    app.use(options.authenticationMiddleware);
  }

  app.get('/health/live', (request, response) => {
    response.json({
      requestId: getRequestId(request),
      service: 'api',
      status: 'ok',
      timestamp: clock().toISOString(),
    } satisfies HealthResponse);
  });

  app.get('/health/ready', async (request, response) => {
    const checks = await readinessCheck().catch((error: unknown): ReadinessChecks => {
      request.log.warn({ error: describeError(error) }, 'Readiness check failed');
      return { application: 'down' };
    });
    const healthy = Object.values(checks).every((status) => status === 'up');

    response.status(healthy ? 200 : 503).json({
      checks,
      requestId: getRequestId(request),
      service: 'api',
      status: healthy ? 'ok' : 'unavailable',
      timestamp: clock().toISOString(),
    });
  });

  // Both stores require that a member can delete their account, and its data, from the app.
  app.delete('/v1/users/me', async (request, response) => {
    const subject = requireSubject(request);
    if (options.accountDeletionService === undefined)
      throw new ApiError(
        503,
        'ACCOUNT_DELETION_UNAVAILABLE',
        'Account deletion is not available right now. Try again shortly.',
      );

    response.json({
      data: await options.accountDeletionService.deleteAccount(subject),
      requestId: getRequestId(request),
    } satisfies AccountDeletionResponse);
  });

  app.put('/v1/users/me', async (request, response) => {
    response.json({
      data: await findOrCreateCurrentUser(requireSubject(request)),
      requestId: getRequestId(request),
    } satisfies CurrentUserResponse);
  });

  app.patch('/v1/users/me/profile', async (request, response) => {
    const subject = requireSubject(request);
    const input = updateProfileRequestSchema.safeParse(request.body);

    if (!input.success)
      throw invalidProfile(
        input.error.issues.map((issue) => ({
          code: issue.code,
          message:
            profileFieldMessages[String(issue.path[0])] ?? 'This profile field is not supported.',
          path: issue.path.join('.') || 'profile',
        })),
      );

    const { birthDate, displayName, height, identity, location, preferences } = input.data;
    if (birthDate !== undefined && !isAtLeastAge(birthDate, clock().toISOString().slice(0, 10), 18))
      throw invalidProfile([
        {
          code: 'too_young',
          message: 'You must be 18 or older to use Merge.',
          path: 'birthDate',
        },
      ]);

    const user = await findOrCreateCurrentUser(subject);
    const section = <T>(
      step: OnboardingStep,
      value: T | undefined,
      save: SaveProfileSection<T> = () =>
        Promise.reject(new Error('Profile persistence is not configured.')),
    ) => (value === undefined ? undefined : { step, save: () => save(user.id, value) });
    const update =
      section('NAME', displayName, options.saveProfileDisplayName) ??
      section('BIRTHDAY', birthDate, options.saveProfileBirthDate) ??
      section('IDENTITY', identity, options.saveProfileIdentity) ??
      section('PREFERENCES', preferences, options.saveProfilePreferences) ??
      section('LOCATION', location, options.saveProfileLocation) ??
      section('DETAILS', height, options.saveProfileHeight);

    if (update === undefined)
      throw new Error('The validated profile update did not contain a supported field.');
    requireStep(user, update.step);

    response.json({
      data: await update.save(),
      requestId: getRequestId(request),
    } satisfies ProfileResponse);
  });

  app.get('/v1/users/me/profile-photos', async (request, response) => {
    const { user, service } = await photoAccess(request);

    response.json({
      data: await service.list(user.id),
      onboardingStep: user.onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePhotoListResponse);
  });

  app.post('/v1/users/me/profile-photo-upload-intents', async (request, response) => {
    const { user, service } = await photoAccess(request);
    const decision = uploadIntents.take(user.id);

    if (!decision.allowed) {
      response.setHeader('Retry-After', Math.ceil(decision.retryAfterMs / 1000).toString());
      throw new ApiError(
        429,
        'RATE_LIMITED',
        'You’ve added a lot of photos quickly. Wait a minute and try again.',
      );
    }

    response.status(201).json({
      data: service.createUploadIntent(user.id),
      requestId: getRequestId(request),
    } satisfies ProfilePhotoUploadIntentResponse);
  });

  app.post('/v1/users/me/profile-photos', async (request, response) => {
    const { user, service } = await photoAccess(request);
    const upload = parseInput(
      createProfilePhotoRequestSchema,
      request.body,
      'The uploaded photo proof is invalid.',
    );

    response.status(201).json({
      data: await service.add(user.id, upload),
      onboardingStep: user.onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePhotoListResponse);
  });

  app.put('/v1/users/me/profile-photos', async (request, response) => {
    const { user, service } = await photoAccess(request);
    const { photoIds } = parseInput(
      completeProfilePhotosRequestSchema,
      request.body,
      'Add at least four different photos before continuing.',
    );
    const { onboardingStep, photos } = await service.complete(user.id, photoIds);

    response.json({
      data: photos,
      onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePhotoListResponse);
  });

  app.delete('/v1/users/me/profile-photos/:photoId', async (request, response) => {
    const { user, service } = await photoAccess(request);
    const photoId = parseInput(
      profilePhotoIdSchema,
      request.params.photoId,
      'The profile photo ID is invalid.',
    );
    const photos = await service.remove(user.id, photoId);
    if (photos === null) throw new ApiError(404, 'NOT_FOUND', 'That profile photo was not found.');

    response.json({
      data: photos,
      onboardingStep: user.onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePhotoListResponse);
  });

  app.get('/v1/users/me/profile-prompts', async (request, response) => {
    const { user, service } = await promptAccess(request);

    response.json({
      data: await service.list(user.id),
      onboardingStep: user.onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePromptListResponse);
  });

  app.put('/v1/users/me/profile-prompts', async (request, response) => {
    const { user, service } = await promptAccess(request);
    const { prompts } = parseInput(
      completeProfilePromptsRequestSchema,
      request.body,
      'Choose three different prompts and answer each with at least five words or 30 characters.',
    );
    const { answers, onboardingStep } = await service.complete(user.id, prompts);

    response.json({
      data: answers,
      onboardingStep,
      requestId: getRequestId(request),
    } satisfies ProfilePromptListResponse);
  });

  app.get('/v1/users/me/profile-review', async (request, response) => {
    const { user, service } = await publicationAccess(request);

    response.json({
      data: await service.get(user.id),
      requestId: getRequestId(request),
    } satisfies ProfileReviewResponse);
  });

  app.put('/v1/users/me/profile-publication', async (request, response) => {
    const { user, service } = await publicationAccess(request);

    response.json({
      data: await service.publish(user.id),
      requestId: getRequestId(request),
    } satisfies ProfileReviewResponse);
  });

  const shared = { requireSubject, requestId: getRequestId };
  const findCurrentUser = options.findCurrentUser ?? findOrCreateCurrentUser;
  app.use(
    '/v1',
    createDiscoveryRouter({
      ...shared,
      service: options.discoveryService,
      findOrCreateCurrentUser,
    }),
    createNotificationRouter({
      ...shared,
      preferences: options.notificationPreferences,
      devices: options.notificationDevices,
      findCurrentUser,
    }),
    createMessagingRouter({ ...shared, service: options.messagingService, findCurrentUser }),
  );

  app.use(() => {
    throw new ApiError(404, 'NOT_FOUND', 'The requested resource was not found.');
  });

  const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
    void next;
    let rejection = toApiError(error);
    if (rejection === null) {
      request.log.error({ error: describeError(error) }, 'Unhandled request error');
      rejection = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong.');
    }
    const { code, details, message, status } = rejection;

    response.status(status).json({
      error: { code, ...(details === undefined ? {} : { details }), message },
      requestId: getRequestId(request),
    } satisfies ApiErrorResponse);
  };

  app.use(errorHandler);

  return app;
}
