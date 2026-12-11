import { accountDeletionResponseSchema } from '@pro-date/contracts';

import { requestApi, type ApiOptions } from './request';

/** Deletion removes images and the sign-in as well as data, so it is allowed longer than a read. */
export const ACCOUNT_DELETION_TIMEOUT_MS = 45_000;

/** Permanently deletes the signed-in member's account. Resolves with what the server removed. */
export async function deleteAccount(options: ApiOptions): Promise<{ signInRemoved: boolean }> {
  const reply = await requestApi(options, 'users/me', accountDeletionResponseSchema, {
    method: 'DELETE',
    failure: 'Couldn’t delete your account. Try again.',
    timeoutMs: ACCOUNT_DELETION_TIMEOUT_MS,
  });
  return { signInRemoved: reply.data.signInRemoved };
}
