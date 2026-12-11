import { describe, expect, it } from 'vitest';

import {
  type ProfileReviewResponse,
  profileReviewResponseSchema,
} from '../src/profile-publication';
import { prompts, requestId } from './fixtures';

function buildReview(): ProfileReviewResponse {
  return {
    data: {
      missingSections: [],
      photos: Array.from({ length: 4 }, (_, position) => ({
        deliveryUrl: `https://res.cloudinary.com/pro-date-dev/image/upload/profile-${position}.jpg`,
        height: 1600,
        id: `00000000-0000-4000-8000-${(position + 1).toString().padStart(12, '0')}`,
        position,
        width: 1200,
      })),
      profile: {
        arePronounsVisible: true,
        birthDate: '1998-08-19',
        displayName: 'Avery',
        genderIdentity: 'Non-binary',
        hasLocation: true,
        heightCm: 173,
        interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
        isGenderVisible: true,
        isHeightVisible: true,
        locationLabel: 'Bengaluru, Karnataka',
        onboardingStatus: 'IN_PROGRESS',
        onboardingStep: 'REVIEW',
        pronouns: 'they/them',
        relationshipIntent: 'LONG_TERM',
      },
      prompts: prompts.map((prompt, index) => ({
        ...prompt,
        id: `10000000-0000-4000-8000-00000000000${index + 1}`,
      })),
      publishedAt: null,
    },
    requestId,
  };
}

describe('profile review response', () => {
  it('accepts a complete, unpublished profile review', () => {
    expect(profileReviewResponseSchema.parse(buildReview())).toEqual(buildReview());
  });

  it('tracks only supported incomplete sections', () => {
    const review = buildReview();
    review.data.missingSections = ['PHOTOS'];
    review.data.photos = [];

    expect(profileReviewResponseSchema.parse(review).data.missingSections).toEqual(['PHOTOS']);
    expect(() =>
      profileReviewResponseSchema.parse({
        ...review,
        data: { ...review.data, missingSections: ['PAYMENT'] },
      }),
    ).toThrow();
  });

  it('accepts an immutable publication timestamp after publishing', () => {
    const review = buildReview();
    Object.assign(review.data.profile, {
      onboardingStatus: 'COMPLETE',
      onboardingStep: 'COMPLETE',
    });
    review.data.publishedAt = '2026-10-07T08:45:30.000Z';

    expect(profileReviewResponseSchema.parse(review).data.publishedAt).toBe(
      '2026-10-07T08:45:30.000Z',
    );
  });
});
