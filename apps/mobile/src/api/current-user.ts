import { currentUserResponseSchema, type CurrentUserResponse } from '@pro-date/contracts';

import { requestApi, type ApiOptions } from './request';

export type CurrentUser = CurrentUserResponse['data'];

export async function bootstrapCurrentUser(options: ApiOptions): Promise<CurrentUser> {
  const reply = await requestApi(options, 'users/me', currentUserResponseSchema, {
    method: 'PUT',
    failure: 'Couldn’t prepare your profile. Try again.',
  });
  return reply.data;
}
