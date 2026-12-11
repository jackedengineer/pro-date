import { z } from 'zod';

import { dataResponse } from './response';

/**
 * The result of deleting an account. `deleted` means every Merge record for the member is gone.
 * `signInRemoved` is false only when the sign-in provider could not be reached afterwards; the
 * member's Merge data is still deleted, and the client must say what is left.
 */
export const accountDeletionResponseSchema = dataResponse(
  z.object({ deleted: z.literal(true), signInRemoved: z.boolean() }),
);

export type AccountDeletionResponse = z.infer<typeof accountDeletionResponseSchema>;
