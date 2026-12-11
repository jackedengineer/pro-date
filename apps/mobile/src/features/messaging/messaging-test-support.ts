import type { Conversation, Message } from '@pro-date/contracts';
import type { MessagingApi } from '../../api/messaging';
import type { ChatStorage } from './chat-storage';
import type { ChatRow } from './chat-thread';

export const owner = '10000000-0000-4000-8000-000000000001';
export const conversation: Conversation = {
  id: '10000000-0000-4000-8000-000000000002',
  member: { userId: '10000000-0000-4000-8000-000000000003', displayName: 'Avery', photoUrl: null },
  createdAt: '2026-10-08T00:00:00.000Z',
  activityAt: '2026-10-08T00:00:00.000Z',
  lastMessage: null,
};
export const clientId = '10000000-0000-4000-8000-000000000004';
export const message = (sequence = 1): Message => ({
  id: `10000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
  clientId,
  conversationId: conversation.id,
  senderId: owner,
  sequence,
  body: 'Hello Avery',
  createdAt: conversation.createdAt,
});
/** The last page of a conversation's history. */
export const historyPage = (data: Message[], latestSequence = 0, olderCursor?: string) => ({
  data,
  olderCursor: olderCursor ?? null,
  nextAfterSequence: null,
  latestSequence,
});

/** A server whose conversation has no messages and no reactions yet. */
export const quietServer = (): jest.Mocked<MessagingApi> => ({
  interactionChanges: jest.fn().mockResolvedValue({ data: [], nextRevision: 0, latestRevision: 0 }),
  setReaction: jest.fn(),
  capabilities: jest.fn().mockResolvedValue({ replies: true, reactions: false }),
  contexts: jest.fn().mockResolvedValue({ data: [], revision: 0 }),
  conversation: jest.fn().mockResolvedValue(conversation),
  conversations: jest.fn(),
  history: jest.fn().mockResolvedValue(historyPage([])),
  send: jest.fn().mockResolvedValue(message()),
  unmatch: jest.fn(),
});

/** A device that has saved nothing but, usually, the conversation itself. */
export const quietStorage = (
  cached: Conversation | null = conversation,
): jest.Mocked<ChatStorage> => ({
  read: jest.fn().mockResolvedValue({
    conversation: cached,
    messages: [],
    outgoing: [],
    contexts: [],
    capabilities: null,
  }),
  saveCapabilities: jest.fn(),
  saveContexts: jest.fn(),
  saveConversations: jest.fn(),
  cachedConversations: jest.fn().mockResolvedValue([]),
  saveConversation: jest.fn(),
  saveMessages: jest.fn(),
  enqueue: jest.fn(),
  setFailure: jest.fn(),
  remove: jest.fn(),
  clear: jest.fn(),
  pendingIds: jest.fn(),
  close: jest.fn(),
});

/** A sent message its sender has reacted to with a heart. */
export const heartedRow: ChatRow = {
  key: 'saved',
  messageId: 'message',
  conversationId: 'chat',
  senderId: 'owner',
  clientId: 'intent',
  body: 'Hello',
  createdAt: '2026-10-21T12:00:00Z',
  sequence: 1,
  status: 'sent',
  failure: null,
  replyTo: null,
  reactionPending: false,
  reactionError: null,
  context: {
    messageId: 'message',
    revision: 1,
    replyTo: null,
    reactions: [{ userId: 'owner', reaction: 'HEART', revision: 1 }],
  },
};
