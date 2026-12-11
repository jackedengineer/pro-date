import type { ProfileReview } from '@pro-date/contracts';

import type { ProfileActions } from '../../auth/use-profile-actions';

/** A complete, published profile for tests. Its height is hidden. */
export const publishedReview: ProfileReview = {
  missingSections: [],
  photos: [0, 1, 2, 3].map((position) => ({
    deliveryUrl: `https://res.cloudinary.com/demo/image/upload/photo-${position}.jpg`,
    height: 1200,
    id: `00000000-0000-4000-8000-${(position + 1).toString().padStart(12, '0')}`,
    position,
    width: 960,
  })),
  profile: {
    arePronounsVisible: true,
    birthDate: '1998-08-19',
    displayName: 'Avery',
    genderIdentity: 'Non-binary',
    hasLocation: true,
    heightCm: 173,
    interestedIn: ['WOMEN'],
    isGenderVisible: true,
    isHeightVisible: false,
    locationLabel: 'Bengaluru, Karnataka',
    onboardingStatus: 'COMPLETE',
    onboardingStep: 'COMPLETE',
    pronouns: 'they/them',
    relationshipIntent: 'LONG_TERM',
  },
  prompts: [
    {
      answer: 'I build tiny tools that make creative work feel lighter.',
      id: '10000000-0000-4000-8000-000000000001',
      position: 0,
      promptId: 'weekend_build',
    },
    {
      answer: 'Coffee, a long walk, and one wildly specific playlist.',
      id: '10000000-0000-4000-8000-000000000002',
      position: 1,
      promptId: 'debug_bad_day',
    },
    {
      answer: 'Curious questions, kind reviews, and excellent snack choices.',
      id: '10000000-0000-4000-8000-000000000003',
      position: 2,
      promptId: 'merge_criteria',
    },
  ],
  publishedAt: '2026-11-01T10:00:00.000Z',
};

/** The same profile finished but not yet published, with every detail visible. */
export const reviewableDraft: ProfileReview = {
  ...publishedReview,
  profile: {
    ...publishedReview.profile,
    isHeightVisible: true,
    onboardingStatus: 'IN_PROGRESS',
    onboardingStep: 'REVIEW',
  },
  publishedAt: null,
};

/** Every profile call as a mock, with the loads already answered. */
export function mockProfileActions(overrides: Partial<ProfileActions> = {}) {
  return {
    captureLocation: jest.fn(),
    completePhotos: jest.fn(),
    completePrompts: jest.fn(),
    loadPhotos: jest.fn().mockResolvedValue([]),
    loadProfileReview: jest.fn().mockResolvedValue(reviewableDraft),
    loadPrompts: jest.fn().mockResolvedValue([]),
    pickPhoto: jest.fn(),
    publishProfile: jest.fn(),
    removePhoto: jest.fn(),
    saveBirthDate: jest.fn(),
    saveDisplayName: jest.fn(),
    saveHeight: jest.fn(),
    saveIdentity: jest.fn(),
    saveLocation: jest.fn(),
    savePreferences: jest.fn(),
    uploadPhoto: jest.fn(),
    ...overrides,
  } satisfies ProfileActions;
}
