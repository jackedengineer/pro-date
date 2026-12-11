import type { UpdateProfileRequest } from '@pro-date/contracts';

import { reply, requestId, sent, signedIn } from './api-test-support';
import { saveProfile, type ProfileCheckpoint } from './profile';

const draft: ProfileCheckpoint = {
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
  onboardingStatus: 'IN_PROGRESS',
  onboardingStep: 'IDENTITY',
  pronouns: null,
  relationshipIntent: null,
};

describe('saveProfile', () => {
  it.each<{ update: UpdateProfileRequest; checkpoint: ProfileCheckpoint }>([
    {
      update: { displayName: 'Ada' },
      checkpoint: { ...draft, displayName: 'Ada', onboardingStep: 'BIRTHDAY' },
    },
    {
      update: { birthDate: '2000-02-29' },
      checkpoint: { ...draft, birthDate: '2000-02-29', displayName: 'Ada' },
    },
    {
      update: {
        identity: {
          arePronounsVisible: true,
          genderIdentity: 'Non-binary',
          isGenderVisible: false,
          pronouns: 'they/them',
        },
      },
      checkpoint: {
        ...draft,
        genderIdentity: 'Non-binary',
        isGenderVisible: false,
        onboardingStep: 'PREFERENCES',
        pronouns: 'they/them',
      },
    },
    {
      update: {
        preferences: {
          interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
          relationshipIntent: 'LONG_TERM',
        },
      },
      checkpoint: {
        ...draft,
        interestedIn: ['WOMEN', 'NON_BINARY_PEOPLE'],
        onboardingStep: 'LOCATION',
        relationshipIntent: 'LONG_TERM',
      },
    },
    {
      update: {
        location: {
          countryCode: 'IN',
          latitude: 19.076,
          locality: 'Mumbai',
          longitude: 72.8777,
          region: 'Maharashtra',
        },
      },
      checkpoint: {
        ...draft,
        hasLocation: true,
        locationLabel: 'Mumbai, Maharashtra',
        onboardingStep: 'DETAILS',
      },
    },
    {
      update: { height: { centimeters: 173, isVisible: true } },
      checkpoint: { ...draft, heightCm: 173, onboardingStep: 'PHOTOS' },
    },
  ])(
    'sends an authenticated patch and validates the $checkpoint.onboardingStep checkpoint',
    async ({ checkpoint, update }) => {
      const api = signedIn(reply({ data: checkpoint, requestId }));

      await expect(saveProfile(api, update)).resolves.toEqual(checkpoint);
      expect(api.fetchImplementation).toHaveBeenCalledWith(...sent('PATCH', '/profile', update));
    },
  );

  it('fails before making a request when the session has expired', async () => {
    const api = { ...signedIn(), getToken: () => Promise.resolve(null) };

    await expect(saveProfile(api, { displayName: 'Ada' })).rejects.toThrow(
      'Your session expired. Sign in again.',
    );
    expect(api.fetchImplementation).not.toHaveBeenCalled();
  });

  it('uses the safe API message when persistence fails', async () => {
    const error = { code: 'INTERNAL_ERROR', message: 'Something went wrong.' };
    const api = signedIn(reply({ error, requestId }, 500));

    await expect(saveProfile(api, { displayName: 'Ada' })).rejects.toThrow('Something went wrong.');
  });

  it('rejects a successful response that violates the profile contract', async () => {
    await expect(
      saveProfile(signedIn(reply({ data: {} })), { displayName: 'Ada' }),
    ).rejects.toThrow('The server returned an unexpected response.');
  });
});
