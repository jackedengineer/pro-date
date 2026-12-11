import type { ApiErrorDetail } from '@pro-date/contracts';
import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';

/** A rejection the client should see. The app's error handler writes it as the API envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function parseInput<T>(schema: z.ZodType<T>, value: unknown, message: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(422, 'VALIDATION_ERROR', message);
  return result.data;
}

/** What each `/v1` resource router needs from the app. */
export interface RouterOptions {
  /** The verified sign-in subject; rejects the request when there is none. */
  requireSubject: (request: Request) => string;
  requestId: (request: Request) => string;
}

/** Runs a handler for the viewer its router admitted and replies through the response contract. */
export const viewerRoute =
  ({ requestId }: RouterOptions) =>
  (
    schema: z.ZodType,
    run: (viewerId: string, request: Request) => Promise<object>,
  ): RequestHandler =>
  async (request, response) => {
    const body = await run(response.locals.viewerId as string, request);
    response.json(schema.parse({ ...body, requestId: requestId(request) }));
  };
