import { describe, expect, it } from 'vitest';

import {
  completeProfilePromptsRequestSchema,
  PROFILE_PROMPT_CATALOGUE,
  profilePromptAnswerInputSchema,
} from '../src/profile-prompt';
import { prompts } from './fixtures';

describe('profile prompt contracts', () => {
  it('ships a focused catalogue of twenty distinct conversation starters', () => {
    expect(PROFILE_PROMPT_CATALOGUE).toHaveLength(20);
    expect(new Set(PROFILE_PROMPT_CATALOGUE.map((prompt) => prompt.id)).size).toBe(20);
    expect(PROFILE_PROMPT_CATALOGUE.every((prompt) => prompt.text.split(/\s+/).length >= 6)).toBe(
      true,
    );
  });

  it('requires sentence-shaped answers rather than one-word replies', () => {
    expect(
      profilePromptAnswerInputSchema.safeParse({
        answer: 'Coffee.',
        position: 0,
        promptId: 'debug_bad_day',
      }).success,
    ).toBe(false);
    expect(profilePromptAnswerInputSchema.parse(prompts[0])).toEqual(prompts[0]);
  });

  it('accepts a clear five-word sentence even when it is under thirty characters', () => {
    const answer = {
      answer: 'I like tea and dogs.',
      position: 0,
      promptId: 'debug_bad_day',
    } as const;

    expect(profilePromptAnswerInputSchema.parse(answer)).toEqual(answer);
  });

  it('accepts a substantial thirty-character answer even when it has fewer than five words', () => {
    const answer = {
      answer: 'Delightfully overengineered weekends.',
      position: 0,
      promptId: 'weekend_build',
    } as const;

    expect(answer.answer.length).toBeGreaterThanOrEqual(30);
    expect(answer.answer.split(/\s+/)).toHaveLength(3);
    expect(profilePromptAnswerInputSchema.parse(answer)).toEqual(answer);
  });

  it('requires exactly three unique prompts in a unique order', () => {
    const [first, second, third] = prompts;
    expect(completeProfilePromptsRequestSchema.parse({ prompts })).toEqual({ prompts });
    for (const invalid of [
      [first, second],
      [first, { ...second, promptId: 'weekend_build' }, third],
      [first, { ...second, position: 0 }, third],
    ])
      expect(completeProfilePromptsRequestSchema.safeParse({ prompts: invalid }).success).toBe(
        false,
      );
  });
});
