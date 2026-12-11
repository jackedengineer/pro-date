import { describe, expect, it } from 'vitest';

import { currentUserResponseSchema } from '../src/current-user.js';
import { requestId } from './fixtures';

const buildResponse = (data: object = {}) => ({
  data: {
    id: '91f16792-62c5-4b98-8292-10763e72db7d',
    onboardingStep: 'NAME',
    onboardingStatus: 'NOT_STARTED',
    ...data,
  },
  requestId,
});

describe('currentUserResponseSchema', () => {
  it.each(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETE'])(
    'accepts the %s onboarding status',
    (onboardingStatus) => {
      const response = buildResponse({ onboardingStatus });

      expect(currentUserResponseSchema.parse(response)).toEqual(response);
    },
  );

  it('accepts the independently resumable profile-details checkpoint', () => {
    const response = buildResponse({ onboardingStep: 'DETAILS' });

    expect(currentUserResponseSchema.parse(response).data.onboardingStep).toBe('DETAILS');
  });

  it('strips provider identifiers outside the public user contract', () => {
    const response = buildResponse({ clerkSubject: 'user_provider_identifier' });

    expect(currentUserResponseSchema.parse(response)).toEqual(buildResponse());
  });

  it.each([
    { field: 'id', value: 'not-a-uuid' },
    { field: 'onboardingStep', value: 'UNKNOWN' },
    { field: 'onboardingStatus', value: 'UNKNOWN' },
  ])('rejects an invalid user $field', ({ field, value }) => {
    const response = buildResponse({ [field]: value });

    expect(currentUserResponseSchema.safeParse(response).success).toBe(false);
  });
});
