import { eq } from 'drizzle-orm';

import { requireRow, type Database } from './client.js';
import { users } from './schema.js';

const currentUserSelection = {
  id: users.id,
  onboardingStatus: users.onboardingStatus,
  onboardingStep: users.onboardingStep,
};

export function buildCurrentUserUpsertQuery(database: Database, clerkSubject: string) {
  return database
    .insert(users)
    .values({ clerkSubject })
    .onConflictDoUpdate({ set: { clerkSubject }, target: users.clerkSubject })
    .returning(currentUserSelection);
}

export function buildCurrentUserDeleteQuery(database: Database, clerkSubject: string) {
  return database
    .delete(users)
    .where(eq(users.clerkSubject, clerkSubject))
    .returning({ id: users.id });
}

export function createCurrentUserRepository(database: Database) {
  return {
    async findByClerkSubject(clerkSubject: string) {
      const [user] = await database
        .select(currentUserSelection)
        .from(users)
        .where(eq(users.clerkSubject, clerkSubject))
        .limit(1);
      return user ?? null;
    },
    /**
     * Deletes the member and, through the schema's cascades, everything that belongs to them:
     * profile, photos, prompts, pull requests, matches, messages, blocks, reports and devices.
     * Returns the deleted id, or null when there was no account to delete.
     */
    async deleteByClerkSubject(clerkSubject: string): Promise<string | null> {
      const [deleted] = await buildCurrentUserDeleteQuery(database, clerkSubject);
      return deleted?.id ?? null;
    },
    async findOrCreateByClerkSubject(clerkSubject: string) {
      return requireRow(
        await buildCurrentUserUpsertQuery(database, clerkSubject),
        'The current user could not be persisted.',
      );
    },
  };
}
