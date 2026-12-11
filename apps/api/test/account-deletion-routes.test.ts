import { accountDeletionResponseSchema, apiErrorResponseSchema } from '@pro-date/contracts';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { clerkSubject, createTestApp } from './app-support.js';

const resolveClerkSubject = () => clerkSubject;

describe('DELETE /v1/users/me', () => {
  it('requires a signed-in member', async () => {
    const deleteAccount = vi.fn();
    const response = await request(createTestApp({ accountDeletionService: { deleteAccount } }))
      .delete('/v1/users/me')
      .expect(401);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('UNAUTHORIZED');
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("deletes the caller's own account and reports the outcome", async () => {
    const outcome = { deleted: true, signInRemoved: true };
    const deleteAccount = vi.fn().mockResolvedValue(outcome);
    const response = await request(
      createTestApp({ accountDeletionService: { deleteAccount }, resolveClerkSubject }),
    )
      .delete('/v1/users/me')
      .expect(200);

    expect(accountDeletionResponseSchema.parse(response.body).data).toEqual(outcome);
    // The subject comes from the verified session, never from the request.
    expect(deleteAccount).toHaveBeenCalledWith(clerkSubject);
  });

  it('says so when deletion is not configured, instead of pretending', async () => {
    const response = await request(createTestApp({ resolveClerkSubject }))
      .delete('/v1/users/me')
      .expect(503);

    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe(
      'ACCOUNT_DELETION_UNAVAILABLE',
    );
  });

  it('fails without a partial success when the data could not be deleted', async () => {
    const deleteAccount = vi.fn().mockRejectedValue(new Error('database down'));
    const response = await request(
      createTestApp({ accountDeletionService: { deleteAccount }, resolveClerkSubject }),
    )
      .delete('/v1/users/me')
      .expect(500);

    expect(response.body).not.toHaveProperty('data');
  });
});
