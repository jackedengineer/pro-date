import { describe, expect, it } from 'vitest';

import { isAtLeastAge, profileResponseSchema, updateProfileRequestSchema } from '../src/profile.js';
import { requestId } from './fixtures';

const buildResponse = (profile: object) => ({
  data: {
    arePronounsVisible: true,
    birthDate: null,
    displayName: 'Ada',
    genderIdentity: null,
    hasLocation: false,
    heightCm: null,
    interestedIn: [],
    isGenderVisible: true,
    isHeightVisible: true,
    locationLabel: null,
    onboardingStatus: 'IN_PROGRESS',
    onboardingStep: 'IDENTITY',
    pronouns: null,
    relationshipIntent: null,
    ...profile,
  },
  requestId,
});

const parseUpdate = (update: object) => updateProfileRequestSchema.parse(update);
const isAccepted = (update: object) => updateProfileRequestSchema.safeParse(update).success;

describe('updateProfileRequestSchema', () => {
  it('trims and accepts a display name between 2 and 40 characters', () => {
    expect(parseUpdate({ displayName: '  Ada  ' })).toEqual({ displayName: 'Ada' });
  });

  it.each(['', 'A', 'A'.repeat(41)])('rejects the invalid display name %j', (displayName) => {
    expect(isAccepted({ displayName })).toBe(false);
  });

  it('rejects control characters without excluding international names', () => {
    expect(isAccepted({ displayName: 'Ada\nAdmin' })).toBe(false);
    expect(parseUpdate({ displayName: '李 小龙' })).toEqual({ displayName: '李 小龙' });
  });

  it('rejects fields that are not part of the profile contract', () => {
    expect(
      isAccepted({ clerkSubject: 'user_private_provider_identifier', displayName: 'Ada' }),
    ).toBe(false);
  });

  it('accepts a calendar-only birthday and rejects impossible or timestamp values', () => {
    expect(parseUpdate({ birthDate: '2000-02-29' })).toEqual({ birthDate: '2000-02-29' });
    expect(isAccepted({ birthDate: '2001-02-29' })).toBe(false);
    expect(isAccepted({ birthDate: '2000-02-29T00:00:00.000Z' })).toBe(false);
  });

  it('accepts exactly one profile checkpoint field per update', () => {
    expect(isAccepted({ birthDate: '2000-02-29', displayName: 'Ada' })).toBe(false);
    expect(isAccepted({})).toBe(false);
  });

  it('accepts an inclusive identity and visibility update', () => {
    const identity = {
      arePronounsVisible: true,
      genderIdentity: 'Non-binary',
      isGenderVisible: false,
      pronouns: 'they/them',
    };

    expect(
      parseUpdate({
        identity: { ...identity, genderIdentity: '  Non-binary  ', pronouns: '  they/them  ' },
      }),
    ).toEqual({ identity });
  });

  it('accepts unique dating audiences and a supported relationship intent', () => {
    const preferences = {
      interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
      relationshipIntent: 'LONG_TERM',
    };

    expect(parseUpdate({ preferences })).toEqual({ preferences });
    expect(isAccepted({ preferences: { ...preferences, interestedIn: ['WOMEN', 'WOMEN'] } })).toBe(
      false,
    );
  });

  it('accepts a bounded coarse-location update and rejects leaked detail fields', () => {
    const location = {
      countryCode: 'IN',
      latitude: 19.076,
      locality: 'Mumbai',
      longitude: 72.8777,
      region: 'Maharashtra',
    };

    expect(parseUpdate({ location })).toEqual({ location });
    expect(isAccepted({ location: { ...location, latitude: 91, postalCode: '400001' } })).toBe(
      false,
    );
  });

  it('accepts a canonical height and visibility update', () => {
    const height = { centimeters: 173, isVisible: true };

    expect(parseUpdate({ height })).toEqual({ height });
    expect(isAccepted({ height: { ...height, centimeters: 119 } })).toBe(false);
  });
});

describe('isAtLeastAge', () => {
  it('changes eligibility on the exact calendar birthday', () => {
    expect(isAtLeastAge('2008-10-07', '2026-10-06', 18)).toBe(false);
    expect(isAtLeastAge('2008-10-06', '2026-10-06', 18)).toBe(true);
  });

  it('never treats a future birthday as eligible', () => {
    expect(isAtLeastAge('2027-01-01', '2026-10-06', 18)).toBe(false);
  });
});

describe('profileResponseSchema', () => {
  it('accepts the saved display-name checkpoint', () => {
    const response = buildResponse({ onboardingStep: 'BIRTHDAY' });

    expect(profileResponseSchema.parse(response)).toEqual(response);
  });

  it('strips provider identifiers from the public response', () => {
    const response = buildResponse({
      clerkSubject: 'user_private_provider_identifier',
      onboardingStep: 'BIRTHDAY',
    });

    expect(profileResponseSchema.parse(response).data).not.toHaveProperty('clerkSubject');
  });

  it('accepts the saved birthday checkpoint as a complete profile draft', () => {
    const response = buildResponse({ birthDate: '2000-02-29' });

    expect(profileResponseSchema.parse(response)).toEqual(response);
  });

  it('accepts a complete basic-profile draft without exposing coordinates', () => {
    const response = buildResponse({
      birthDate: '2000-02-29',
      genderIdentity: 'Non-binary',
      hasLocation: true,
      heightCm: 173,
      interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
      isGenderVisible: false,
      locationLabel: 'Mumbai, Maharashtra',
      onboardingStep: 'PHOTOS',
      pronouns: 'they/them',
      relationshipIntent: 'LONG_TERM',
    });

    expect(profileResponseSchema.parse(response)).toEqual(response);
    expect(JSON.stringify(response)).not.toContain('latitude');
    expect(JSON.stringify(response)).not.toContain('longitude');
  });
});
