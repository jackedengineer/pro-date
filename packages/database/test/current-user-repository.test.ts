import { describe, expect, it } from 'vitest';

import { buildCurrentUserUpsertQuery } from '../src/current-user-repository.js';
import { mockDatabase } from './recording-database.js';

describe('current-user repository', () => {
  it('builds one idempotent upsert keyed only by the Clerk subject', () => {
    const { params, sql } = buildCurrentUserUpsertQuery(mockDatabase, 'user_clerk_subject').toSQL();

    expect(sql).toContain('insert into "users"');
    expect(sql).toContain('on conflict ("clerk_subject") do update');
    expect(sql).toContain('returning "id", "onboarding_status", "onboarding_step"');
    expect(params).toEqual(['user_clerk_subject', 'user_clerk_subject']);
    expect(sql).not.toContain('email');
    expect(sql).not.toContain('phone');
  });
});
