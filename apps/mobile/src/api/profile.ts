import {
  profileResponseSchema,
  type ProfileResponse,
  type UpdateProfileRequest,
} from '@pro-date/contracts';

import { requestApi, type ApiOptions } from './request';

export type ProfileCheckpoint = ProfileResponse['data'];

/** Saves one section of the member's profile. */
export async function saveProfile(
  options: ApiOptions,
  update: UpdateProfileRequest,
): Promise<ProfileCheckpoint> {
  const reply = await requestApi(options, 'users/me/profile', profileResponseSchema, {
    method: 'PATCH',
    body: update,
    failure: 'Couldn’t save your profile. Try again.',
  });
  return reply.data;
}
