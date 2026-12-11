import {
  CONVERSATION_UNAVAILABLE,
  type Conversation,
  type Message,
  type MessageContext,
  type ReactionKind,
} from '@pro-date/contracts';
import { ApiRequestError } from '../../api/http-client';
import type { CachedThread, ChatStorage, OutgoingMessage } from './chat-storage';
import { ChatThread, MAX_SERVER_REFUSALS } from './chat-thread';
import {
  clientId,
  conversation,
  historyPage,
  message,
  owner,
  quietServer,
  quietStorage,
} from './messaging-test-support';

const threads: ChatThread[] = [];
afterEach(() => {
  for (const thread of threads.splice(0)) thread.dispose();
});
/** One device and server: each `make` or `open` is an app launch over the same local storage. */
function setup(uuid = () => clientId) {
  let messages: Message[] = [];
  let outgoing: OutgoingMessage[] = [];
  const storage: jest.Mocked<ChatStorage> = {
    ...quietStorage(),
    read: jest.fn((_id) =>
      Promise.resolve({
        conversation,
        messages: [...messages],
        outgoing: [...outgoing],
        contexts: [],
        capabilities: { replies: true, reactions: false },
      }),
    ),
    saveMessages: jest.fn((_id, rows) => {
      messages = [...messages.filter((m) => !rows.some((r) => r.id === m.id)), ...rows];
      outgoing = outgoing.filter(
        (o) => !rows.some((r) => r.clientId === o.clientId && r.senderId === owner),
      );
      return Promise.resolve();
    }),
    enqueue: jest.fn((row) => {
      outgoing.push(row);
      return Promise.resolve();
    }),
    setFailure: jest.fn((id, failure) => {
      outgoing = outgoing.map((o) => (o.clientId === id ? { ...o, failure } : o));
      return Promise.resolve();
    }),
    remove: jest.fn((id) => {
      outgoing = outgoing.filter((o) => o.clientId !== id);
      return Promise.resolve();
    }),
    clear: jest.fn((_id) => {
      messages = [];
      outgoing = [];
      return Promise.resolve();
    }),
    pendingIds: jest.fn().mockResolvedValue([conversation.id]),
  };
  const api = quietServer();
  const make = () => {
    const thread = new ChatThread(conversation.id, owner, storage, api, uuid, jest.fn());
    threads.push(thread);
    return thread;
  };
  const open = async () => {
    const thread = make();
    await thread.ready;
    return thread;
  };
  return { api, storage, make, open };
}
const firstRow = (thread: ChatThread) => thread.getSnapshot().rows[0];
const anySignal = expect.any(AbortSignal) as AbortSignal;

describe('durable chat thread', () => {
  async function reactionThread(sequence = 1, olderCursor?: string) {
    const test = setup();
    const context = { messageId: message(sequence).id, revision: 5, replyTo: null, reactions: [] };
    test.api.capabilities.mockResolvedValue({ replies: true, reactions: true });
    test.api.history.mockResolvedValue(historyPage([message(sequence)], sequence, olderCursor));
    test.api.contexts.mockResolvedValue({ data: [context], revision: 5 });
    test.api.interactionChanges.mockResolvedValue({ data: [], nextRevision: 5, latestRevision: 5 });
    const thread = await test.open();
    thread.setEnabled(true);
    await thread.sync();
    // Drain the one coalesced follow-up requested by setEnabled + explicit sync.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    /** The message's context once the owner's choice is saved. */
    const reacted = (revision: number, reaction: ReactionKind | null, choice = 1) => ({
      ...context,
      revision,
      reactions: [{ userId: owner, reaction, revision: choice }],
    });
    return { ...test, thread, context, reacted };
  }
  it('keeps reaction ACKs out of the replay cursor and never changes inbox activity', async () => {
    const { api, thread, reacted } = await reactionThread();
    api.setReaction.mockResolvedValue(reacted(20, 'HEART'));
    await thread.setReaction(message().id, 'HEART');
    await thread.syncInteractions();
    expect(api.interactionChanges).toHaveBeenLastCalledWith(conversation.id, 5, anySignal);
    expect(firstRow(thread)?.context?.revision).toBe(20);
    expect(thread.getSnapshot().conversation?.activityAt).toBe(conversation.activityAt);
  });
  it('repairs changes to older loaded rows without advancing the cursor from an older-page snapshot', async () => {
    const { api, thread, context, reacted } = await reactionThread(2, 'older');
    const row = (sequence: number) =>
      thread.getSnapshot().rows.find(({ messageId }) => messageId === message(sequence).id);
    api.history.mockResolvedValue(historyPage([message(1)], 2));
    const older = { messageId: message(1).id };
    api.contexts.mockResolvedValue({
      data: [{ ...context, ...older, revision: 100 }],
      revision: 100,
    });
    await thread.loadOlder();
    api.interactionChanges.mockResolvedValue({
      data: [{ ...reacted(101, 'FIRE'), ...older }],
      nextRevision: 101,
      latestRevision: 101,
    });
    const untouched = row(2);
    await thread.syncInteractions();
    expect(api.interactionChanges).toHaveBeenLastCalledWith(conversation.id, 5, anySignal);
    expect(row(1)?.context?.reactions[0]?.reaction).toBe('FIRE');
    expect(row(2)).toBe(untouched);
  });
  it('serializes changes per message and discards a late ACK after revocation', async () => {
    const { api, thread, reacted } = await reactionThread();
    const ack = Promise.withResolvers<MessageContext>();
    api.setReaction.mockReturnValue(ack.promise);
    const write = thread.setReaction(message().id, 'HEART');
    await thread.setReaction(message().id, 'FIRE');
    expect(api.setReaction).toHaveBeenCalledTimes(1);
    expect(firstRow(thread)?.reactionPending).toBe(true);
    expect(firstRow(thread)?.pendingReaction).toBe('HEART');
    // Optimism is presentation-only: server context and disk never contain an invented revision.
    expect(firstRow(thread)?.context?.reactions).toEqual([]);
    await thread.revoke();
    ack.resolve(reacted(6, 'HEART'));
    await write;
    expect(thread.getSnapshot()).toMatchObject({ unavailable: true, rows: [] });
  });
  it('shows replacements and removals before the network responds, then rolls back on failure', async () => {
    const { api, storage, thread, reacted } = await reactionThread();
    api.setReaction.mockResolvedValue(reacted(6, 'HEART'));
    await thread.setReaction(message().id, 'HEART');
    storage.saveContexts.mockClear();
    let fail = (_error: Error) => {};
    api.setReaction.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)));
    const replacement = thread.setReaction(message().id, 'FIRE');
    expect(firstRow(thread)?.pendingReaction).toBe('FIRE');
    expect(storage.saveContexts).not.toHaveBeenCalled();
    fail(new Error('Connection lost'));
    await replacement;
    expect(firstRow(thread)?.pendingReaction).toBeUndefined();
    expect(firstRow(thread)?.context?.reactions[0]?.reaction).toBe('HEART');
    expect(firstRow(thread)?.reactionError).toContain('Refresh');
    api.contexts.mockResolvedValue({ data: [reacted(6, 'HEART')], revision: 6 });
    await thread.refreshReaction(message().id);
    const removal = thread.setReaction(message().id, 'HEART');
    expect(firstRow(thread)?.pendingReaction).toBeNull();
    fail(new Error('Connection lost'));
    await removal;
    expect(firstRow(thread)?.pendingReaction).toBeUndefined();
    expect(firstRow(thread)?.context?.reactions[0]?.reaction).toBe('HEART');
  });
  it('requires authoritative refresh after an unknown reaction outcome, never queues offline writes', async () => {
    const { api, thread, reacted } = await reactionThread();
    api.setReaction.mockRejectedValue(new ApiRequestError('Timeout', 0, 'TIMEOUT', true));
    await thread.setReaction(message().id, 'HEART');
    expect(firstRow(thread)?.reactionError).toContain('Refresh');
    await thread.setReaction(message().id, 'FIRE');
    expect(api.setReaction).toHaveBeenCalledTimes(1);
    api.contexts.mockResolvedValue({ data: [reacted(6, 'HEART')], revision: 6 });
    await thread.refreshReaction(message().id);
    api.setReaction.mockResolvedValue(reacted(7, null, 2));
    await thread.setReaction(message().id, 'HEART');
    expect(api.setReaction).toHaveBeenLastCalledWith(
      conversation.id,
      message().id,
      { reaction: null, expectedRevision: 1 },
      anySignal,
    );
    thread.setEnabled(false);
    await thread.setReaction(message().id, 'FIRE');
    expect(api.setReaction).toHaveBeenCalledTimes(2);
  });
  it('keeps newer server context when an older ACK follows an optimistic choice', async () => {
    const { api, thread, context, reacted } = await reactionThread();
    const ack = Promise.withResolvers<MessageContext>();
    api.setReaction.mockReturnValue(ack.promise);
    const write = thread.setReaction(message().id, 'HEART');
    const reactions: MessageContext['reactions'] = [
      { userId: owner, reaction: 'LIKE', revision: 2 },
      { userId: conversation.member.userId, reaction: 'FIRE', revision: 1 },
    ];
    api.interactionChanges.mockResolvedValue({
      data: [{ ...context, revision: 8, reactions }],
      nextRevision: 8,
      latestRevision: 8,
    });
    await thread.syncInteractions();
    expect(firstRow(thread)?.pendingReaction).toBe('HEART');
    ack.resolve(reacted(6, 'HEART'));
    await write;
    const saved = firstRow(thread);
    expect(saved?.pendingReaction).toBeUndefined();
    expect(saved?.context?.revision).toBe(8);
    expect(saved?.context?.reactions.map((state) => state.reaction)).toEqual(['LIKE', 'FIRE']);
  });
  it('keeps a reply target and send ID through offline restart', async () => {
    const { api, storage, open } = setup();
    await storage.saveMessages(conversation.id, [message(2)]);
    const thread = await open();
    thread.selectReply(message(2).id);
    await thread.send('A thoughtful reply');
    expect((await storage.read(conversation.id)).outgoing[0]?.replyTo?.messageId).toBe(
      message(2).id,
    );
    expect(thread.getSnapshot().replyTo).toBeNull();
    thread.dispose();
    const restarted = await open();
    restarted.setEnabled(true);
    await restarted.flush();
    expect(api.send).toHaveBeenCalledWith(
      conversation.id,
      { clientId, body: 'A thoughtful reply', replyToMessageId: message(2).id },
      anySignal,
    );
  });
  it('preserves reply selection if saving the outgoing intent fails', async () => {
    const { storage, open } = setup();
    await storage.saveMessages(conversation.id, [message()]);
    storage.enqueue.mockRejectedValue(new Error('disk full'));
    const thread = await open();
    thread.selectReply(message().id);
    await expect(thread.send('hello')).rejects.toThrow('draft');
    expect(thread.getSnapshot().replyTo?.messageId).toBe(message().id);
  });
  it('does not clear a newer reply selection when an earlier save finishes', async () => {
    const { storage, open } = setup();
    await storage.saveMessages(conversation.id, [message(1), message(2)]);
    const saved = Promise.withResolvers<void>();
    storage.enqueue.mockReturnValue(saved.promise);
    const thread = await open();
    thread.selectReply(message(1).id);
    const send = thread.send('first reply');
    thread.selectReply(message(2).id);
    saved.resolve();
    await send;
    expect(thread.getSnapshot().replyTo?.messageId).toBe(message(2).id);
  });
  it('does not restore a revoked chat from a delayed network response', async () => {
    const { api, storage, open } = setup();
    const response = Promise.withResolvers<Conversation>();
    api.conversation.mockReturnValue(response.promise);
    const thread = await open();
    thread.setEnabled(true);
    const sync = thread.sync();
    await Promise.resolve();
    await thread.revoke();
    response.resolve(conversation);
    await sync;
    expect(storage.saveConversation).not.toHaveBeenCalled();
    expect(thread.getSnapshot()).toMatchObject({ unavailable: true, conversation: null, rows: [] });
  });
  it('does not restore a revoked chat from a delayed cache read', async () => {
    const { storage, make } = setup();
    const cache = Promise.withResolvers<CachedThread>();
    storage.read.mockReturnValue(cache.promise);
    const thread = make();
    await thread.revoke();
    cache.resolve({
      conversation,
      messages: [message()],
      outgoing: [],
      contexts: [],
      capabilities: null,
    });
    await thread.ready;
    expect(thread.getSnapshot()).toMatchObject({ unavailable: true, conversation: null, rows: [] });
  });
  it('renders immediately, persists before sending, and recovers the same ID after restart', async () => {
    const { api, storage, open } = setup();
    const first = await open();
    const queued = first.send('Hello Avery');
    expect(firstRow(first)?.body).toBe('Hello Avery');
    await queued;
    expect(api.send).not.toHaveBeenCalled();
    first.dispose();
    const restarted = await open();
    restarted.setEnabled(true);
    await restarted.flush();
    expect(api.send).toHaveBeenCalledWith(
      conversation.id,
      { clientId, body: 'Hello Avery' },
      anySignal,
    );
    expect(restarted.getSnapshot().rows).toHaveLength(1);
    expect(firstRow(restarted)?.status).toBe('sent');
    expect((await storage.read(conversation.id)).outgoing).toHaveLength(0);
  });
  it('retries an unknown commit outcome without creating another bubble or send ID', async () => {
    const { api, open } = setup();
    const thread = await open();
    api.send.mockRejectedValueOnce(new ApiRequestError('Timeout', 0, 'TIMEOUT', true));
    await thread.send('Hello Avery');
    thread.setEnabled(true);
    await thread.flush();
    expect(firstRow(thread)?.status).toBe('queued');
    await thread.flush();
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(api.send.mock.calls.map((call) => call[1].clientId)).toEqual([clientId, clientId]);
    expect(thread.getSnapshot().rows).toHaveLength(1);
  });
  it('does not skip incoming messages when a later send acknowledgment arrives first', async () => {
    const { api, open } = setup();
    const thread = await open();
    thread.setEnabled(true);
    await thread.sync();
    api.send.mockResolvedValueOnce(message(3));
    await thread.send('Hello Avery');
    await thread.flush();
    const { userId } = conversation.member;
    const incoming = { ...message(2), senderId: userId, clientId: userId };
    api.history.mockResolvedValueOnce(historyPage([incoming, message(3)], 3));
    await thread.sync();
    expect(api.history).toHaveBeenLastCalledWith(conversation.id, { afterSequence: 0 }, anySignal);
    expect(thread.getSnapshot().rows.map((row) => row.sequence)).toEqual([2, 3]);
  });
  it('clears cached private content when access is revoked and stops queued sends', async () => {
    const { api, storage, open } = setup();
    const thread = await open();
    await thread.send('Hello Avery');
    api.conversation.mockRejectedValue(
      new ApiRequestError('Unavailable', 404, CONVERSATION_UNAVAILABLE, false),
    );
    thread.setEnabled(true);
    await thread.sync();
    expect(thread.getSnapshot().unavailable).toBe(true);
    expect(thread.getSnapshot().rows).toEqual([]);
    expect(storage.clear).toHaveBeenCalledWith(conversation.id);
  });
  it('rejects persistence failures instead of discarding the composer draft', async () => {
    const { storage, open } = setup();
    storage.enqueue.mockRejectedValue(new Error('Disk full'));
    const thread = await open();
    await expect(thread.send('Hello Avery')).rejects.toThrow('save');
    expect(thread.getSnapshot().rows).toEqual([]);
  });

  it('keeps local history and queued messages when a 404 is not the conversation verdict', async () => {
    const { api, storage, open } = setup();
    const thread = await open();
    await thread.send('Hello Avery');
    // A proxy, misrouted deploy or missing route answers 404 without the explicit code.
    api.conversation.mockRejectedValue(new ApiRequestError('Not found', 404, 'NOT_FOUND', false));
    thread.setEnabled(true);
    await thread.sync();
    expect(thread.getSnapshot().unavailable).toBe(false);
    expect(thread.getSnapshot().rows).toHaveLength(1);
    expect(storage.clear).not.toHaveBeenCalled();
  });
  it('marks only the affected message failed on a stray 404 send', async () => {
    const { api, storage, open } = setup();
    const thread = await open();
    api.send.mockRejectedValue(new ApiRequestError('Not found', 404, 'REQUEST_FAILED', false));
    await thread.send('Hello Avery');
    thread.setEnabled(true);
    await thread.flush();
    expect(thread.getSnapshot().unavailable).toBe(false);
    expect(firstRow(thread)?.status).toBe('failed');
    expect((await storage.read(conversation.id)).outgoing).toHaveLength(1);
  });
  describe('a message the server keeps refusing', () => {
    const ids = ['10000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a2'];
    /** Queues two messages, the first of which the server refuses, and flushes some times. */
    async function flushTwoMessages(firstFailure: ApiRequestError, times: number) {
      let next = 0;
      const { api, open } = setup(() => ids[next++]!);
      api.send.mockImplementation((_id, input) =>
        input.clientId === ids[0]
          ? Promise.reject(firstFailure)
          : Promise.resolve({ ...message(2), clientId: input.clientId, body: input.body }),
      );
      const thread = await open();
      await thread.send('First');
      await thread.send('Second');
      thread.setEnabled(true);
      for (let attempt = 0; attempt < times; attempt++) await thread.flush();
      const sentIds = () => api.send.mock.calls.map((call) => call[1].clientId);
      const status = (body: string) =>
        thread.getSnapshot().rows.find((row) => row.body === body)?.status;
      return { thread, sentIds, status };
    }

    it('stops blocking later messages after repeated refusals, keeping it for Retry', async () => {
      const { thread, sentIds, status } = await flushTwoMessages(
        new ApiRequestError('Replies are unavailable right now.', 503, 'PROFILE_UNAVAILABLE', true),
        MAX_SERVER_REFUSALS - 1,
      );
      expect(sentIds().every((id) => id === ids[0])).toBe(true);
      await thread.flush();
      expect(status('First')).toBe('failed');
      expect(status('Second')).toBe('sent');
      expect(sentIds().at(-1)).toBe(ids[1]);
    });

    it.each([
      ['an unreachable server', new ApiRequestError('Offline', 0, 'NETWORK', true)],
      ['rate limiting', new ApiRequestError('Slow down', 429, 'RATE_LIMITED', true)],
    ])('keeps waiting through %s instead of failing the message', async (_label, failure) => {
      const { sentIds, status } = await flushTwoMessages(failure, MAX_SERVER_REFUSALS * 2);
      expect(status('First')).toBe('queued');
      expect(sentIds().every((id) => id === ids[0])).toBe(true);
    });
  });
});
