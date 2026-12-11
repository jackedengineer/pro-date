import type { OnboardingStep } from '@pro-date/contracts';
import pino from 'pino';
import { vi } from 'vitest';

import { createApiApp, type ApiAppOptions } from '../src/app.js';

export const requestId = '59a2c4a6-110e-470e-bcab-c762c18dec45';
export const userId = '729438da-99b3-4d3d-b566-bfe94401829b';
export const clerkSubject = 'user_private_clerk_subject';
export const timestamp = '2026-10-04T11:00:00.000Z';

/** An API with quiet logs, a fixed clock and a fixed request ID. Nobody is signed in by default. */
export function createTestApp(options: ApiAppOptions = {}) {
  return createApiApp({
    clock: () => new Date(timestamp),
    logger: pino({ level: 'silent' }),
    requestId: () => requestId,
    ...options,
  });
}

/** The same API, called by a member who has reached `onboardingStep`. */
export function createMemberApp(onboardingStep: OnboardingStep, options: ApiAppOptions = {}) {
  return createTestApp({
    findOrCreateCurrentUser: vi.fn().mockResolvedValue({
      id: userId,
      onboardingStatus: onboardingStep === 'COMPLETE' ? 'COMPLETE' : 'IN_PROGRESS',
      onboardingStep,
    }),
    resolveClerkSubject: () => clerkSubject,
    ...options,
  });
}
