import {
  profilePromptAnswerSchema,
  type OnboardingStep,
  type ProfilePromptAnswerInput,
} from '@pro-date/contracts';
import type { ProfilePromptAnswerRecord } from '@pro-date/database';

interface ProfilePromptRepository {
  complete: (
    userId: string,
    prompts: ProfilePromptAnswerInput[],
  ) => Promise<{ answers: ProfilePromptAnswerRecord[]; onboardingStep: OnboardingStep }>;
  list: (userId: string) => Promise<ProfilePromptAnswerRecord[]>;
}

const parseAnswers = (records: ProfilePromptAnswerRecord[]) =>
  records.map((record) => profilePromptAnswerSchema.parse(record));

export function createProfilePromptService(repository: ProfilePromptRepository) {
  return {
    async complete(userId: string, prompts: ProfilePromptAnswerInput[]) {
      const result = await repository.complete(userId, prompts);

      return { answers: parseAnswers(result.answers), onboardingStep: result.onboardingStep };
    },
    async list(userId: string) {
      return parseAnswers(await repository.list(userId));
    },
  };
}

export type ProfilePromptService = ReturnType<typeof createProfilePromptService>;
