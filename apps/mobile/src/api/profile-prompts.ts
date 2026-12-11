import {
  completeProfilePromptsRequestSchema,
  profilePromptListResponseSchema,
  type OnboardingStep,
  type ProfilePromptAnswer,
  type ProfilePromptAnswerInput,
} from '@pro-date/contracts';

import { requestApi, type ApiOptions } from './request';

export interface CompletedProfilePrompts {
  answers: ProfilePromptAnswer[];
  onboardingStep: OnboardingStep;
}

const path = 'users/me/profile-prompts';
const unexpected = 'The server returned an unexpected prompt response.';

export async function listProfilePrompts(options: ApiOptions): Promise<ProfilePromptAnswer[]> {
  const reply = await requestApi(options, path, profilePromptListResponseSchema, {
    failure: 'Couldn’t load your prompt draft. Try again.',
    unexpected,
  });
  return reply.data;
}

export async function completeProfilePrompts({
  prompts,
  ...options
}: ApiOptions & { prompts: ProfilePromptAnswerInput[] }): Promise<CompletedProfilePrompts> {
  const input = completeProfilePromptsRequestSchema.safeParse({ prompts });
  if (!input.success)
    throw new Error('Write three distinct answers with at least five words or 30 characters each.');

  const reply = await requestApi(options, path, profilePromptListResponseSchema, {
    method: 'PUT',
    body: input.data,
    failure: 'Couldn’t save your prompts. Try again.',
    unexpected,
  });
  return { answers: reply.data, onboardingStep: reply.onboardingStep };
}
