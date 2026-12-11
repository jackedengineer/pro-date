export const apiBaseUrl = 'https://api.prodate.example';
export const requestId = '59a2c4a6-110e-470e-bcab-c762c18dec45';

export const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

/** A signed-in member's API options over a server that gives these replies in order. */
export function signedIn(...replies: Response[]) {
  const fetchImplementation = jest.fn();
  for (const response of replies) fetchImplementation.mockResolvedValueOnce(response);
  return { apiBaseUrl, fetchImplementation, getToken: () => Promise.resolve('session-token') };
}

/** The exact request a signed-in client should send under `/v1/users/me`. */
export const sent = (method: string, path: string, body?: unknown): [string, object] => [
  `${apiBaseUrl}/v1/users/me${path}`,
  {
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: {
      Accept: 'application/json',
      Authorization: 'Bearer session-token',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    method,
  },
];
