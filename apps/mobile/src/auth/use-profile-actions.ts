import { useAuth } from '@clerk/expo';
import type {
  HeightUpdate,
  IdentityUpdate,
  LocationUpdate,
  PreferencesUpdate,
  ProfilePromptAnswerInput,
} from '@pro-date/contracts';
import { useMemo } from 'react';

import { saveProfile } from '../api/profile';
import {
  addProfilePhoto,
  completeProfilePhotos,
  deleteProfilePhoto,
  listProfilePhotos,
  type LocalProfilePhoto,
} from '../api/profile-photos';
import { completeProfilePrompts, listProfilePrompts } from '../api/profile-prompts';
import { loadProfileReview, publishProfile } from '../api/profile-publication';
import type { ApiOptions } from '../api/request';
import { apiBaseUrl } from '../config/public-env';
import { captureProfileLocation } from '../features/onboarding/device-location';
import { pickProfilePhoto } from '../features/onboarding/profile-photo-picker';

/**
 * Every profile read and write, bound to the signed-in session. Shared by profile setup and by
 * editing a single part of a finished profile, so both save through exactly the same calls.
 */
export function useProfileActions() {
  const { getToken } = useAuth();

  return useMemo(() => {
    const bind =
      <A extends unknown[], R>(call: (api: ApiOptions, ...args: A) => Promise<R>) =>
      (...args: A): Promise<R> =>
        apiBaseUrl === null
          ? Promise.reject(new Error('The Merge API is not configured.'))
          : call({ apiBaseUrl, getToken }, ...args);

    return {
      captureLocation: captureProfileLocation,
      completePhotos: bind((api, photoIds: string[]) =>
        completeProfilePhotos({ ...api, photoIds }),
      ),
      completePrompts: bind((api, prompts: ProfilePromptAnswerInput[]) =>
        completeProfilePrompts({ ...api, prompts }),
      ),
      loadPhotos: bind(listProfilePhotos),
      loadProfileReview: bind(loadProfileReview),
      loadPrompts: bind(listProfilePrompts),
      pickPhoto: pickProfilePhoto,
      publishProfile: bind(publishProfile),
      removePhoto: bind((api, photoId: string) => deleteProfilePhoto({ ...api, photoId })),
      saveBirthDate: bind((api, birthDate: string) => saveProfile(api, { birthDate })),
      saveDisplayName: bind((api, displayName: string) => saveProfile(api, { displayName })),
      saveHeight: bind((api, height: HeightUpdate) => saveProfile(api, { height })),
      saveIdentity: bind((api, identity: IdentityUpdate) => saveProfile(api, { identity })),
      saveLocation: bind((api, location: LocationUpdate) => saveProfile(api, { location })),
      savePreferences: bind((api, preferences: PreferencesUpdate) =>
        saveProfile(api, { preferences }),
      ),
      uploadPhoto: bind((api, photo: LocalProfilePhoto, position: number) =>
        addProfilePhoto({ ...api, photo, position }),
      ),
    };
  }, [getToken]);
}

export type ProfileActions = ReturnType<typeof useProfileActions>;
