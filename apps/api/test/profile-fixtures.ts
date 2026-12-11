import type { ProfilePromptAnswerInput, ProfileReview } from '@pro-date/contracts';

export const promptInputs: ProfilePromptAnswerInput[] = [
  {
    answer: 'I build tiny tools that make creative work feel lighter.',
    position: 0,
    promptId: 'weekend_build',
  },
  {
    answer: 'Coffee, a long walk, and one wildly specific playlist.',
    position: 1,
    promptId: 'debug_bad_day',
  },
  {
    answer: 'Curious questions, kind reviews, and excellent snack choices.',
    position: 2,
    promptId: 'merge_criteria',
  },
];

export const review: ProfileReview = {
  missingSections: [],
  photos: Array.from({ length: 4 }, (_, position) => ({
    deliveryUrl: `https://res.cloudinary.com/pro-date-dev/image/upload/profile-${position}.jpg`,
    height: 1600,
    id: `00000000-0000-4000-8000-00000000000${position + 1}`,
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
    interestedIn: ['WOMEN'],
    isGenderVisible: true,
    isHeightVisible: true,
    locationLabel: 'Bengaluru, Karnataka',
    onboardingStatus: 'IN_PROGRESS',
    onboardingStep: 'REVIEW',
    pronouns: 'they/them',
    relationshipIntent: 'LONG_TERM',
  },
  prompts: promptInputs.map((prompt) => ({
    ...prompt,
    id: `10000000-0000-4000-8000-00000000000${prompt.position + 1}`,
  })),
  publishedAt: null,
};

export const publishedReview: ProfileReview = {
  ...review,
  profile: { ...review.profile, onboardingStatus: 'COMPLETE', onboardingStep: 'COMPLETE' },
  publishedAt: '2026-10-07T08:45:30.000Z',
};
