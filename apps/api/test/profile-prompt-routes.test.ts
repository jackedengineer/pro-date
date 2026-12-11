import { apiErrorResponseSchema, profilePromptListResponseSchema } from '@pro-date/contracts';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createMemberApp, createTestApp, requestId, userId } from './app-support.js';
import { promptInputs as prompts, review } from './profile-fixtures.js';

describe('profile prompt routes', () => {
  it('requires authentication', async () => {
    const response = await request(createTestApp()).get('/v1/users/me/profile-prompts').expect(401);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('UNAUTHORIZED');
  });

  it('does not expose prompt editing before the prompt checkpoint', async () => {
    const complete = vi.fn();
    const response = await request(
      createMemberApp('PHOTOS', { profilePromptService: { complete, list: vi.fn() } }),
    )
      .put('/v1/users/me/profile-prompts')
      .send({ prompts })
      .expect(409);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('ONBOARDING_STEP_REQUIRED');
    expect(complete).not.toHaveBeenCalled();
  });

  it('lists the saved prompt draft', async () => {
    const list = vi.fn().mockResolvedValue(review.prompts);
    const response = await request(
      createMemberApp('PROMPTS', { profilePromptService: { complete: vi.fn(), list } }),
    )
      .get('/v1/users/me/profile-prompts')
      .expect(200);

    expect(profilePromptListResponseSchema.parse(response.body)).toEqual({
      data: review.prompts,
      onboardingStep: 'PROMPTS',
      requestId,
    });
    expect(list).toHaveBeenCalledWith(userId);
  });

  it('rejects generic or duplicate prompt answers', async () => {
    const complete = vi.fn();
    const response = await request(
      createMemberApp('PROMPTS', { profilePromptService: { complete, list: vi.fn() } }),
    )
      .put('/v1/users/me/profile-prompts')
      .send({
        prompts: prompts.map(({ position }) => ({
          answer: 'Coffee.',
          position,
          promptId: 'weekend_build',
        })),
      })
      .expect(422);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('VALIDATION_ERROR');
    expect(complete).not.toHaveBeenCalled();
  });

  it('persists three strong answers and advances to review', async () => {
    const complete = vi
      .fn()
      .mockResolvedValue({ answers: review.prompts, onboardingStep: 'REVIEW' });
    const response = await request(
      createMemberApp('PROMPTS', { profilePromptService: { complete, list: vi.fn() } }),
    )
      .put('/v1/users/me/profile-prompts')
      .send({ prompts })
      .expect(200);

    expect(profilePromptListResponseSchema.parse(response.body)).toEqual({
      data: review.prompts,
      onboardingStep: 'REVIEW',
      requestId,
    });
    expect(complete).toHaveBeenCalledWith(userId, prompts);
  });
});
