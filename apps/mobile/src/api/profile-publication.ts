import { profileReviewResponseSchema, type ProfileReview } from '@pro-date/contracts';

import { requestApi, type ApiOptions } from './request';

async function requestProfileReview(
  options: ApiOptions,
  path: string,
  method: 'GET' | 'PUT',
): Promise<ProfileReview> {
  const reply = await requestApi(options, path, profileReviewResponseSchema, {
    method,
    failure: 'Couldn’t prepare your profile review. Try again.',
    unexpected: 'The server returned an unexpected profile response.',
  });
  return reply.data;
}

export const loadProfileReview = (options: ApiOptions) =>
  requestProfileReview(options, 'users/me/profile-review', 'GET');
export const publishProfile = (options: ApiOptions) =>
  requestProfileReview(options, 'users/me/profile-publication', 'PUT');
