import { apiErrorResponseSchema } from '@pro-date/contracts';
import type { z } from 'zod';
import type { ApiOptions } from './request';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}
/** No answer arrived, so the same request is worth sending again. */
const unanswered = (message: string, code: string) => new ApiRequestError(message, 0, code, true);

export interface HttpClientOptions extends ApiOptions {
  timeoutMs?: number;
}
type Init = Omit<RequestInit, 'signal'> & { signal?: AbortSignal | undefined };

export function createHttpClient({
  apiBaseUrl,
  getToken,
  fetchImplementation = fetch,
  timeoutMs = 12_000,
}: HttpClientOptions) {
  return async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    init: Init = {},
  ): Promise<T> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = () => controller.abort();
    const aborted = new Promise<never>((_, reject) => {
      controller.signal.addEventListener(
        'abort',
        () =>
          reject(
            unanswered(
              'Connection interrupted. Your queued message is safe on this device.',
              'INTERRUPTED',
            ),
          ),
        { once: true },
      );
    });
    init.signal?.addEventListener('abort', abort, { once: true });
    if (init.signal?.aborted) controller.abort();
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          unanswered('Taking longer than expected. We’ll retry your queued message.', 'TIMEOUT'),
        );
        controller.abort();
      }, timeoutMs);
    });
    const operation = async () => {
      const token = await getToken();
      if (controller.signal.aborted) throw unanswered('Request interrupted.', 'INTERRUPTED');
      if (token === null)
        throw new ApiRequestError(
          'Your session expired. Sign in again.',
          401,
          'UNAUTHENTICATED',
          false,
        );
      const response = await fetchImplementation(`${apiBaseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...init.headers,
          Authorization: `Bearer ${token}`,
        },
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const parsed = apiErrorResponseSchema.safeParse(body);
        throw new ApiRequestError(
          parsed.success ? parsed.data.error.message : 'Couldn’t complete this request. Try again.',
          response.status,
          parsed.success ? parsed.data.error.code : 'REQUEST_FAILED',
          response.status === 408 || response.status === 429 || response.status >= 500,
        );
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success)
        throw new ApiRequestError(
          'The server returned an unexpected response. Refresh.',
          response.status,
          'INVALID_RESPONSE',
          false,
        );
      return parsed.data;
    };
    try {
      return await Promise.race([operation(), deadline, aborted]);
    } catch (failure: unknown) {
      if (failure instanceof ApiRequestError) throw failure;
      throw unanswered(
        'You’re offline or the server is unavailable. Your queued message stays on this device.',
        'NETWORK',
      );
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', abort);
    }
  };
}

/**
 * A client for replies whose `data` is all the caller needs. Pass `unconfirmed` for writes that,
 * unlike message intents, are not in a durable offline queue: it replaces the queued-message text
 * when no answer arrived.
 */
export function createDataClient(options: HttpClientOptions, unconfirmed?: string) {
  const request = createHttpClient(options);
  return async <T>(path: string, schema: z.ZodType<{ data: T }>, init?: Init): Promise<T> => {
    try {
      return (await request(path, schema, init)).data;
    } catch (failure: unknown) {
      if (unconfirmed !== undefined && failure instanceof ApiRequestError && failure.status === 0)
        throw new ApiRequestError(unconfirmed, 0, failure.code, failure.retryable);
      throw failure;
    }
  };
}
