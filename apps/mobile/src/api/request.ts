import { apiErrorResponseSchema } from '@pro-date/contracts';
import type { z } from 'zod';

export type GetSessionToken = () => Promise<string | null>;

export interface ApiOptions {
  apiBaseUrl: string;
  fetchImplementation?: typeof fetch;
  getToken: GetSessionToken;
}

/**
 * Sends one request and reads its JSON body, null when it has none. With a deadline, a request on
 * a stalled network fails instead of leaving the screen locked on its spinner.
 */
export async function fetchJson(
  fetchImplementation: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs?: number,
): Promise<{ body: unknown; response: Response }> {
  const exchange = async (signal?: AbortSignal) => {
    const response = await fetchImplementation(
      url,
      signal === undefined ? init : { ...init, signal },
    );
    try {
      return { body: (await response.json()) as unknown, response };
    } catch {
      return { body: null, response };
    }
  };
  if (timeoutMs === undefined) return exchange();

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('That took too long. Check your connection and try again.'));
      controller.abort();
    }, timeoutMs);
  });
  try {
    return await Promise.race([exchange(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

interface RequestDetails {
  method?: 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';
  body?: unknown;
  /** Shown when the request fails without a message from the API. */
  failure: string;
  /** Shown when a successful reply does not match the contract. */
  unexpected?: string;
  timeoutMs?: number;
}

/** Sends one request as the signed-in member and returns the reply, checked against its contract. */
export async function requestApi<T>(
  { apiBaseUrl, fetchImplementation = fetch, getToken }: ApiOptions,
  path: string,
  schema: z.ZodType<T>,
  {
    method = 'GET',
    body,
    failure,
    unexpected = 'The server returned an unexpected response.',
    timeoutMs,
  }: RequestDetails,
): Promise<T> {
  const token = await getToken();
  if (token === null) throw new Error('Your session expired. Sign in again.');

  const headers = { Accept: 'application/json', Authorization: `Bearer ${token}` };
  const { body: reply, response } = await fetchJson(
    fetchImplementation,
    `${apiBaseUrl}/v1/${path}`,
    body === undefined
      ? { headers, method }
      : {
          body: JSON.stringify(body),
          headers: { ...headers, 'Content-Type': 'application/json' },
          method,
        },
    timeoutMs,
  );

  if (!response.ok) {
    const error = apiErrorResponseSchema.safeParse(reply);
    throw new Error(error.success ? error.data.error.message : failure);
  }
  const parsed = schema.safeParse(reply);
  if (!parsed.success) throw new Error(unexpected);
  return parsed.data;
}
