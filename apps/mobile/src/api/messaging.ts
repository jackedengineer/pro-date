import {
  conversationResponseSchema,
  chatCapabilitiesResponseSchema,
  messageContextResponseSchema,
  messageContextQuerySchema,
  interactionChangesResponseSchema,
  messageReactionResponseSchema,
  setMessageReactionSchema,
  type SetMessageReaction,
  type MessageContexts,
  type InteractionChanges,
  conversationsResponseSchema,
  messageHistoryResponseSchema,
  messageResponseSchema,
  actionResponseSchema,
  sendMessageSchema,
  type MessageHistory,
  type MessageHistoryQuery,
  type SendMessage,
  currentUserResponseSchema,
} from '@pro-date/contracts';
import {
  ApiRequestError,
  createDataClient,
  createHttpClient,
  type HttpClientOptions,
} from './http-client';

export function createMessagingApi(options: HttpClientOptions) {
  const request = createHttpClient(options);
  const requestData = createDataClient(options);
  const path = (id: string) => `/v1/conversations/${encodeURIComponent(id)}`;
  const assertExpected = (isExpected: boolean) => {
    if (!isExpected)
      throw new ApiRequestError(
        'The server sent an unexpected response. Refresh before trying again.',
        502,
        'INVALID_RESPONSE',
        false,
      );
  };
  return {
    interactionChanges: (
      id: string,
      afterRevision: number,
      signal?: AbortSignal,
    ): Promise<InteractionChanges> =>
      request(
        `${path(id)}/interaction-changes?afterRevision=${afterRevision}&limit=50`,
        interactionChangesResponseSchema,
        { signal },
      ),
    setReaction: async (
      id: string,
      messageId: string,
      input: SetMessageReaction,
      signal?: AbortSignal,
    ) => {
      const result = await requestData(
        `${path(id)}/messages/${encodeURIComponent(messageId)}/reaction`,
        messageReactionResponseSchema,
        { method: 'PUT', body: JSON.stringify(setMessageReactionSchema.parse(input)), signal },
      );
      assertExpected(result.messageId === messageId);
      return result;
    },
    capabilities: (id: string, signal?: AbortSignal) =>
      requestData(`${path(id)}/capabilities`, chatCapabilitiesResponseSchema, { signal }),
    contexts: async (id: string, ids: string[], signal?: AbortSignal): Promise<MessageContexts> => {
      messageContextQuerySchema.parse({ ids: ids.join(',') });
      const page = await request(
        `${path(id)}/message-context?ids=${encodeURIComponent(ids.join(','))}`,
        messageContextResponseSchema,
        { signal },
      );
      assertExpected(page.data.every((context) => ids.includes(context.messageId)));
      return page;
    },
    conversations: async (cursor?: string, signal?: AbortSignal) => {
      const { data, nextCursor } = await request(
        `/v1/conversations?limit=20${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
        conversationsResponseSchema,
        { signal },
      );
      return { data, nextCursor };
    },
    conversation: (id: string, signal?: AbortSignal) =>
      requestData(path(id), conversationResponseSchema, { signal }),
    history: (
      id: string,
      query: Partial<MessageHistoryQuery> = {},
      signal?: AbortSignal,
    ): Promise<MessageHistory> => {
      const params = new URLSearchParams({ limit: '50' });
      if (query.cursor !== undefined) params.set('cursor', query.cursor);
      if (query.afterSequence !== undefined)
        params.set('afterSequence', String(query.afterSequence));
      return request(`${path(id)}/messages?${params}`, messageHistoryResponseSchema, { signal });
    },
    send: async (id: string, input: SendMessage, signal?: AbortSignal) =>
      requestData(`${path(id)}/messages`, messageResponseSchema, {
        method: 'POST',
        body: JSON.stringify(sendMessageSchema.parse(input)),
        signal,
      }),
    unmatch: async (id: string) => {
      await request(path(id), actionResponseSchema, { method: 'DELETE' });
    },
  };
}
export type MessagingApi = ReturnType<typeof createMessagingApi>;
export const bootstrapChatUser = (options: HttpClientOptions) =>
  createDataClient(options)('/v1/users/me', currentUserResponseSchema, { method: 'PUT' });
