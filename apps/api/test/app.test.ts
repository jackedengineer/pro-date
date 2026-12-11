import {
  apiErrorResponseSchema,
  currentUserResponseSchema,
  healthResponseSchema,
  profileResponseSchema,
} from '@pro-date/contracts';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import {
  clerkSubject,
  createMemberApp,
  createTestApp,
  requestId,
  timestamp,
  userId,
} from './app-support.js';

const emptyProfileDraft = {
  arePronounsVisible: true,
  birthDate: null,
  displayName: null,
  genderIdentity: null,
  hasLocation: false,
  heightCm: null,
  interestedIn: [],
  isGenderVisible: true,
  isHeightVisible: true,
  locationLabel: null,
  onboardingStatus: 'IN_PROGRESS' as const,
  onboardingStep: 'IDENTITY' as const,
  pronouns: null,
  relationshipIntent: null,
};

const newUser = { id: userId, onboardingStep: 'NAME', onboardingStatus: 'NOT_STARTED' } as const;
const identity = {
  arePronounsVisible: true,
  genderIdentity: 'Non-binary',
  isGenderVisible: false,
  pronouns: 'they/them',
};

describe('API application', () => {
  it('rejects oversized JSON as a client error without echoing private content', async () => {
    const response = await request(createTestApp())
      .post('/v1/unknown')
      .send({ private: 'x'.repeat(110000) })
      .expect(413);
    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(JSON.stringify(response.body)).not.toContain('xxxx');
  });
  it('returns a contract-valid liveness response', async () => {
    const response = await request(createTestApp()).get('/health/live').expect(200);

    expect(response.headers['x-request-id']).toBe(requestId);
    expect(healthResponseSchema.parse(response.body)).toEqual({
      requestId,
      service: 'api',
      status: 'ok',
      timestamp,
    });
  });

  it('returns readiness only when dependencies are available', async () => {
    const response = await request(createTestApp()).get('/health/ready').expect(200);

    expect(healthResponseSchema.parse(response.body)).toEqual({
      checks: { application: 'up' },
      requestId,
      service: 'api',
      status: 'ok',
      timestamp,
    });
  });

  it('returns a safe unavailable response when readiness fails', async () => {
    const response = await request(
      createTestApp({
        readinessCheck: () =>
          Promise.reject<Record<string, 'up' | 'down'>>(
            new Error('postgres://admin:secret@example.test'),
          ),
      }),
    )
      .get('/health/ready')
      .expect(503);

    expect(healthResponseSchema.parse(response.body)).toEqual({
      checks: { application: 'down' },
      requestId,
      service: 'api',
      status: 'unavailable',
      timestamp,
    });
    expect(JSON.stringify(response.body)).not.toContain('secret');
  });

  it('returns a safe JSON envelope for an unknown route', async () => {
    const response = await request(createTestApp()).get('/v1/unknown').expect(404);

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'NOT_FOUND', message: 'The requested resource was not found.' },
      requestId,
    });
  });

  it('handles malformed JSON without exposing implementation details', async () => {
    const response = await request(createTestApp())
      .post('/v1/unknown')
      .set('content-type', 'application/json')
      .send('{')
      .expect(400);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'MALFORMED_JSON', message: 'The request body must contain valid JSON.' },
      requestId,
    });
    expect(JSON.stringify(response.body)).not.toContain('SyntaxError');
  });

  it('rejects an unauthenticated current-user bootstrap request', async () => {
    const response = await request(createTestApp()).put('/v1/users/me').expect(401);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Authentication is required.' },
      requestId,
    });
  });

  it('creates or retrieves the current internal user without exposing the Clerk subject', async () => {
    const findOrCreateCurrentUser = vi.fn().mockResolvedValue(newUser);

    const response = await request(createMemberApp('NAME', { findOrCreateCurrentUser }))
      .put('/v1/users/me')
      .expect(200);

    expect(findOrCreateCurrentUser).toHaveBeenCalledOnce();
    expect(findOrCreateCurrentUser).toHaveBeenCalledWith(clerkSubject);
    expect(currentUserResponseSchema.parse(response.body)).toEqual({ data: newUser, requestId });
    expect(JSON.stringify(response.body)).not.toContain(clerkSubject);
  });

  it('returns the same current user when bootstrap is repeated', async () => {
    const currentUser = { id: userId, onboardingStep: 'BIRTHDAY', onboardingStatus: 'IN_PROGRESS' };
    const findOrCreateCurrentUser = vi.fn().mockResolvedValue(currentUser);
    const app = createMemberApp('NAME', { findOrCreateCurrentUser });

    const firstResponse = await request(app).put('/v1/users/me').expect(200);
    const secondResponse = await request(app).put('/v1/users/me').expect(200);

    expect(currentUserResponseSchema.parse(firstResponse.body).data).toEqual(currentUser);
    expect(currentUserResponseSchema.parse(secondResponse.body).data).toEqual(currentUser);
    expect(findOrCreateCurrentUser).toHaveBeenCalledTimes(2);
  });

  it('rejects an unauthenticated profile update', async () => {
    const response = await request(createTestApp())
      .patch('/v1/users/me/profile')
      .send({ displayName: 'Ada' })
      .expect(401);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'UNAUTHORIZED', message: 'Authentication is required.' },
      requestId,
    });
  });

  it('returns field-level details for an invalid profile update', async () => {
    const response = await request(createTestApp({ resolveClerkSubject: () => clerkSubject }))
      .patch('/v1/users/me/profile')
      .send({ displayName: 'A' })
      .expect(422);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            code: 'too_small',
            message: 'Your name must be between 2 and 40 characters.',
            path: 'displayName',
          },
        ],
        message: 'Check the highlighted profile fields.',
      },
      requestId,
    });
  });

  it('persists a trimmed display name and advances onboarding', async () => {
    const findOrCreateCurrentUser = vi.fn().mockResolvedValue(newUser);
    const saved = { ...emptyProfileDraft, displayName: 'Ada', onboardingStep: 'BIRTHDAY' };
    const saveProfileDisplayName = vi.fn().mockResolvedValue(saved);

    const response = await request(
      createMemberApp('NAME', { findOrCreateCurrentUser, saveProfileDisplayName }),
    )
      .patch('/v1/users/me/profile')
      .send({ displayName: '  Ada  ' })
      .expect(200);

    expect(findOrCreateCurrentUser).toHaveBeenCalledWith(clerkSubject);
    expect(saveProfileDisplayName).toHaveBeenCalledWith(userId, 'Ada');
    expect(profileResponseSchema.parse(response.body)).toEqual({ data: saved, requestId });
    expect(JSON.stringify(response.body)).not.toContain(clerkSubject);
  });

  it('rejects a birthday that is under 18 using the server clock', async () => {
    const saveProfileBirthDate = vi.fn();
    const response = await request(
      createTestApp({ resolveClerkSubject: () => clerkSubject, saveProfileBirthDate }),
    )
      .patch('/v1/users/me/profile')
      .send({ birthDate: '2008-10-05' })
      .expect(422);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        details: [
          {
            code: 'too_young',
            message: 'You must be 18 or older to use Merge.',
            path: 'birthDate',
          },
        ],
        message: 'Check the highlighted profile fields.',
      },
      requestId,
    });
    expect(saveProfileBirthDate).not.toHaveBeenCalled();
  });

  it('persists a calendar birthday and advances onboarding to identity', async () => {
    const saved = { ...emptyProfileDraft, birthDate: '2000-02-29', displayName: 'Ada' };
    const saveProfileBirthDate = vi.fn().mockResolvedValue(saved);

    const response = await request(createMemberApp('BIRTHDAY', { saveProfileBirthDate }))
      .patch('/v1/users/me/profile')
      .send({ birthDate: '2000-02-29' })
      .expect(200);

    expect(saveProfileBirthDate).toHaveBeenCalledWith(userId, '2000-02-29');
    expect(profileResponseSchema.parse(response.body)).toEqual({ data: saved, requestId });
  });

  it('persists identity and pronoun visibility before advancing to preferences', async () => {
    const saveProfileIdentity = vi.fn().mockResolvedValue({
      ...emptyProfileDraft,
      ...identity,
      onboardingStep: 'PREFERENCES',
    });

    const response = await request(createMemberApp('IDENTITY', { saveProfileIdentity }))
      .patch('/v1/users/me/profile')
      .send({ identity })
      .expect(200);

    expect(saveProfileIdentity).toHaveBeenCalledWith(userId, identity);
    expect(profileResponseSchema.parse(response.body).data.onboardingStep).toBe('PREFERENCES');
  });

  it('rejects a profile section when an earlier checkpoint is incomplete', async () => {
    const saveProfileIdentity = vi.fn();
    const response = await request(createMemberApp('BIRTHDAY', { saveProfileIdentity }))
      .patch('/v1/users/me/profile')
      .send({ identity })
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: {
        code: 'ONBOARDING_STEP_REQUIRED',
        message: 'Complete the earlier profile steps first.',
      },
      requestId,
    });
    expect(saveProfileIdentity).not.toHaveBeenCalled();
  });

  it('persists dating preferences before advancing to location', async () => {
    const preferences = {
      interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
      relationshipIntent: 'LONG_TERM',
    };
    const saveProfilePreferences = vi
      .fn()
      .mockResolvedValue({ ...emptyProfileDraft, ...preferences, onboardingStep: 'LOCATION' });

    const response = await request(createMemberApp('PREFERENCES', { saveProfilePreferences }))
      .patch('/v1/users/me/profile')
      .send({ preferences })
      .expect(200);

    expect(profileResponseSchema.parse(response.body).data.onboardingStep).toBe('LOCATION');
  });

  it('persists exact location without returning coordinates', async () => {
    const saved = {
      hasLocation: true,
      locationLabel: 'Mumbai, Maharashtra',
      onboardingStep: 'DETAILS',
    };
    const saveProfileLocation = vi.fn().mockResolvedValue({ ...emptyProfileDraft, ...saved });

    const response = await request(createMemberApp('LOCATION', { saveProfileLocation }))
      .patch('/v1/users/me/profile')
      .send({
        location: {
          countryCode: 'IN',
          latitude: 19.076,
          locality: 'Mumbai',
          longitude: 72.8777,
          region: 'Maharashtra',
        },
      })
      .expect(200);

    expect(profileResponseSchema.parse(response.body).data).toMatchObject(saved);
    expect(JSON.stringify(response.body)).not.toContain('19.076');
    expect(JSON.stringify(response.body)).not.toContain('72.8777');
  });

  it('persists canonical height before advancing to photos', async () => {
    const saveProfileHeight = vi
      .fn()
      .mockResolvedValue({ ...emptyProfileDraft, heightCm: 173, onboardingStep: 'PHOTOS' });

    const response = await request(createMemberApp('DETAILS', { saveProfileHeight }))
      .patch('/v1/users/me/profile')
      .send({ height: { centimeters: 173, isVisible: true } })
      .expect(200);

    expect(profileResponseSchema.parse(response.body).data).toMatchObject({
      heightCm: 173,
      onboardingStatus: 'IN_PROGRESS',
      onboardingStep: 'PHOTOS',
    });
  });
});
