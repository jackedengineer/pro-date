import { apiErrorResponseSchema, profileReviewResponseSchema } from '@pro-date/contracts';
import { ProfileIncompleteError } from '@pro-date/database';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createMemberApp, createTestApp, requestId, userId } from './app-support.js';
import { publishedReview, review } from './profile-fixtures.js';

describe('profile publication routes', () => {
  it('requires authentication for profile review', async () => {
    const response = await request(createTestApp()).get('/v1/users/me/profile-review').expect(401);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('UNAUTHORIZED');
  });

  it('keeps review unavailable until all earlier onboarding steps are committed', async () => {
    const get = vi.fn();
    const response = await request(
      createMemberApp('PROMPTS', { profilePublicationService: { get, publish: vi.fn() } }),
    )
      .get('/v1/users/me/profile-review')
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('ONBOARDING_STEP_REQUIRED');
    expect(get).not.toHaveBeenCalled();
  });

  it('returns the complete server-owned review model', async () => {
    const get = vi.fn().mockResolvedValue(review);
    const response = await request(
      createMemberApp('REVIEW', { profilePublicationService: { get, publish: vi.fn() } }),
    )
      .get('/v1/users/me/profile-review')
      .expect(200);

    expect(profileReviewResponseSchema.parse(response.body)).toEqual({ data: review, requestId });
    expect(get).toHaveBeenCalledWith(userId);
  });

  it('publishes an eligible profile idempotently', async () => {
    const publish = vi.fn().mockResolvedValue(publishedReview);
    const response = await request(
      createMemberApp('REVIEW', { profilePublicationService: { get: vi.fn(), publish } }),
    )
      .put('/v1/users/me/profile-publication')
      .expect(200);

    expect(profileReviewResponseSchema.parse(response.body).data).toEqual(publishedReview);
    expect(publish).toHaveBeenCalledWith(userId);
  });

  it('returns safe missing-section diagnostics for an incomplete profile', async () => {
    const publish = vi.fn().mockRejectedValue(new ProfileIncompleteError(['PHOTOS']));
    const response = await request(
      createMemberApp('REVIEW', { profilePublicationService: { get: vi.fn(), publish } }),
    )
      .put('/v1/users/me/profile-publication')
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body)).toEqual({
      error: {
        code: 'PROFILE_INCOMPLETE',
        details: [
          {
            code: 'missing_section',
            message: 'Complete your profile photos before publishing.',
            path: 'PHOTOS',
          },
        ],
        message: 'Complete the missing profile sections before publishing.',
      },
      requestId,
    });
  });
});
