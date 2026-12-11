import type { ProfilePromptAnswerInput } from '@pro-date/contracts';
import { asc, eq } from 'drizzle-orm';

import type { Database } from './client.js';
import { buildOnboardingProgressQuery, requireProgress } from './profile-repository.js';
import { profilePromptAnswers } from './schema.js';

const profilePromptSelection = {
  answer: profilePromptAnswers.answer,
  id: profilePromptAnswers.id,
  position: profilePromptAnswers.position,
  promptId: profilePromptAnswers.promptId,
};

export type ProfilePromptAnswerRecord = Pick<
  typeof profilePromptAnswers.$inferSelect,
  keyof typeof profilePromptSelection
>;

export function buildProfilePromptDeleteQuery(database: Database, userId: string) {
  return database.delete(profilePromptAnswers).where(eq(profilePromptAnswers.userId, userId));
}

export function buildProfilePromptInsertQuery(
  database: Database,
  userId: string,
  prompts: ProfilePromptAnswerInput[],
) {
  return database
    .insert(profilePromptAnswers)
    .values(prompts.map((prompt) => ({ ...prompt, userId })))
    .returning(profilePromptSelection);
}

export function buildProfilePromptListQuery(database: Database, userId: string) {
  return database
    .select(profilePromptSelection)
    .from(profilePromptAnswers)
    .where(eq(profilePromptAnswers.userId, userId))
    .orderBy(asc(profilePromptAnswers.position));
}

export function createProfilePromptRepository(database: Database) {
  return {
    complete: (userId: string, prompts: ProfilePromptAnswerInput[]) =>
      database.transaction(async (transaction) => {
        await buildProfilePromptDeleteQuery(transaction, userId);
        await buildProfilePromptInsertQuery(transaction, userId, prompts);
        const { onboardingStep } = requireProgress(
          await buildOnboardingProgressQuery(transaction, userId, 'REVIEW'),
        );
        return { answers: await buildProfilePromptListQuery(transaction, userId), onboardingStep };
      }),

    list(userId: string): Promise<ProfilePromptAnswerRecord[]> {
      return buildProfilePromptListQuery(database, userId);
    },
  };
}
