import {
  apiErrorResponseSchema,
  profilePhotoListResponseSchema,
  profilePhotoUploadIntentResponseSchema,
  type OnboardingStep,
  type ProfilePhoto,
} from '@pro-date/contracts';
import { ProfilePhotoMinimumError } from '@pro-date/database';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import type { ApiAppOptions } from '../src/app.js';
import {
  ProfilePhotoSlotConflictError,
  type ProfilePhotoService,
} from '../src/media/profile-photo-service.js';
import { createMemberApp, createTestApp, requestId, userId } from './app-support.js';

const photosPath = '/v1/users/me/profile-photos';
const intentsPath = '/v1/users/me/profile-photo-upload-intents';
const publicId = `pro-date/users/${userId}/profile/7d256e61-ed8f-41ba-a8bb-7b5dcc279f29`;
const upload = { position: 0, publicId, signature: 'a'.repeat(40), version: 1_790_000_001 };
const intent = {
  apiKey: '123456789012345',
  cloudName: 'pro-date-dev',
  maxBytes: 10_485_760,
  publicId,
  signature: 'a'.repeat(40),
  timestamp: 1_791_288_000,
  uploadUrl: 'https://api.cloudinary.com/v1_1/pro-date-dev/image/upload',
};
const photo: ProfilePhoto = {
  deliveryUrl: 'https://res.cloudinary.com/pro-date-dev/image/upload/profile-1.jpg',
  height: 1600,
  id: 'c0b4c84f-68cb-4ba0-b120-7f5af320be1e',
  position: 0,
  width: 1200,
};

function createPhotoApp(
  service: Partial<ProfilePhotoService>,
  step: OnboardingStep = 'PHOTOS',
  options: ApiAppOptions = {},
) {
  return createMemberApp(step, {
    profilePhotoService: {
      add: vi.fn(),
      complete: vi.fn(),
      createUploadIntent: vi.fn(),
      list: vi.fn(),
      remove: vi.fn(),
      ...service,
    },
    ...options,
  });
}

describe('profile photo routes', () => {
  it('requires authentication for the photo collection', async () => {
    const response = await request(createTestApp()).get(photosPath).expect(401);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('UNAUTHORIZED');
  });

  it('returns a safe unavailable response while provider credentials are incomplete', async () => {
    const response = await request(createMemberApp('PHOTOS')).post(intentsPath).expect(503);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: { code: 'MEDIA_UNAVAILABLE', message: 'Photo uploads are not configured yet.' },
      requestId,
    });
  });

  it('issues a contract-valid upload intent at the photo checkpoint', async () => {
    const createUploadIntent = vi.fn().mockReturnValue(intent);
    const response = await request(createPhotoApp({ createUploadIntent }))
      .post(intentsPath)
      .expect(201);

    expect(profilePhotoUploadIntentResponseSchema.parse(response.body).data.publicId).toBe(
      publicId,
    );
    expect(createUploadIntent).toHaveBeenCalledWith(userId);
  });

  it('does not issue upload credentials before the photo checkpoint', async () => {
    const createUploadIntent = vi.fn();
    const response = await request(createPhotoApp({ createUploadIntent }, 'DETAILS'))
      .post(intentsPath)
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('ONBOARDING_STEP_REQUIRED');
    expect(createUploadIntent).not.toHaveBeenCalled();
  });

  it('limits how fast one member can request signed upload slots', async () => {
    let now = new Date('2026-10-06T12:00:00.000Z').getTime();
    const createUploadIntent = vi.fn().mockReturnValue(intent);
    const app = createPhotoApp({ createUploadIntent }, 'PHOTOS', {
      clock: () => new Date(now),
      uploadIntentLimit: { burst: 2, refillPerMinute: 1 },
    });

    await request(app).post(intentsPath).expect(201);
    await request(app).post(intentsPath).expect(201);
    const limited = await request(app).post(intentsPath).expect(429);

    expect(apiErrorResponseSchema.parse(limited.body).error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBe('60');
    expect(createUploadIntent).toHaveBeenCalledTimes(2);

    now += 60_000;
    await request(app).post(intentsPath).expect(201);
    expect(createUploadIntent).toHaveBeenCalledTimes(3);
  });

  it('validates provider proof before adding a photo', async () => {
    const add = vi.fn();
    const response = await request(createPhotoApp({ add }))
      .post(photosPath)
      .send({ position: 9, publicId: 'not-an-asset', signature: 'forged', version: -1 })
      .expect(422);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('VALIDATION_ERROR');
    expect(add).not.toHaveBeenCalled();
  });

  it('confirms and returns the ordered photo collection', async () => {
    const add = vi.fn().mockResolvedValue([photo]);
    const response = await request(createPhotoApp({ add }))
      .post(photosPath)
      .send(upload)
      .expect(201);

    expect(profilePhotoListResponseSchema.parse(response.body)).toEqual({
      data: [photo],
      onboardingStep: 'PHOTOS',
      requestId,
    });
    expect(add).toHaveBeenCalledWith(userId, upload);
  });

  it('returns a recoverable conflict when the selected photo slot is occupied', async () => {
    const add = vi.fn().mockRejectedValue(new ProfilePhotoSlotConflictError());
    const response = await request(createPhotoApp({ add }))
      .post(photosPath)
      .send({ ...upload, position: 1 })
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'That photo slot changed. Reload your draft and try again.',
      },
      requestId,
    });
  });

  it('requires four unique photos before advancing to prompts', async () => {
    const complete = vi.fn();
    const response = await request(createPhotoApp({ complete }))
      .put(photosPath)
      .send({ photoIds: [photo.id] })
      .expect(422);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('VALIDATION_ERROR');
    expect(complete).not.toHaveBeenCalled();
  });

  it('persists ordering and advances an eligible collection to prompts', async () => {
    const photoIds = [
      'c0b4c84f-68cb-4ba0-b120-7f5af320be1e',
      'f5b6be07-e137-4652-b072-c58cb3f6c3dd',
      'cff2a792-62bc-48ef-88ec-a9aee6b6797d',
      'd55c9466-4a17-42cd-a37f-4f5ec835579b',
    ];
    const photos = photoIds.map((id, position) => ({ ...photo, id, position }));
    const complete = vi.fn().mockResolvedValue({ onboardingStep: 'PROMPTS', photos });
    const response = await request(createPhotoApp({ complete }))
      .put(photosPath)
      .send({ photoIds })
      .expect(200);

    expect(profilePhotoListResponseSchema.parse(response.body).onboardingStep).toBe('PROMPTS');
    expect(complete).toHaveBeenCalledWith(userId, photoIds);
  });

  it('removes an owned photo and returns the compacted collection', async () => {
    const remove = vi.fn().mockResolvedValue([]);
    const response = await request(createPhotoApp({ remove }))
      .delete(`${photosPath}/${photo.id}`)
      .expect(200);

    expect(profilePhotoListResponseSchema.parse(response.body).data).toEqual([]);
    expect(remove).toHaveBeenCalledWith(userId, photo.id);
  });

  it('refuses to drop a published profile below its minimum photos', async () => {
    const remove = vi.fn().mockRejectedValue(new ProfilePhotoMinimumError());
    const response = await request(createPhotoApp({ remove }))
      .delete(`${photosPath}/${photo.id}`)
      .expect(409);

    const body = apiErrorResponseSchema.parse(response.body);
    expect(body.error.code).toBe('PROFILE_PHOTOS_REQUIRED');
    expect(body.error.message).toContain('at least four photos');
  });

  it('does not reveal whether another user owns a missing photo', async () => {
    const remove = vi.fn().mockResolvedValue(null);
    const response = await request(createPhotoApp({ remove }))
      .delete(`${photosPath}/${photo.id}`)
      .expect(404);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });
});
