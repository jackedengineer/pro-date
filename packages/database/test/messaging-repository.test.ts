import { describe, expect, it, vi } from 'vitest';
import {
  createMessagingRepository,
  buildConversationAccessQuery,
  buildMessageHistoryQuery,
} from '../src/messaging-repository.js';
import { messages } from '../src/schema.js';
import { compile, recordDatabase } from './recording-database.js';

const viewer = '10000000-0000-4000-8000-000000000001';
const conversation = '10000000-0000-4000-8000-000000000002';
describe('messaging persistence boundaries', () => {
  it('requires membership and excludes blocks/unmatches without relying on discovery eligibility', () => {
    const query = compile(buildConversationAccessQuery(viewer, conversation));
    expect(query.sql).toContain('user_blocks');
    expect(query.sql).toContain('unmatched_at is null');
    expect(query.sql).toContain('first_user_id');
    expect(query.sql).not.toContain(viewer);
    expect(query.params).toContain(viewer);
    expect(query.params).toContain(conversation);
    expect(query.sql).not.toContain('profile_photos');
  });
  it('uses a bounded sequence keyset for ascending reconnect deltas', () => {
    const query = compile(buildMessageHistoryQuery(conversation, { limit: 50, afterSequence: 20 }));
    expect(query.sql).toContain('sequence >');
    expect(query.sql).toContain('sequence asc');
    expect(query.params).toContain(20);
    expect(query.params).toContain(51);
    expect(query.sql).not.toContain('offset');
  });
});

describe('first-commit notification intents', () => {
  const input = { clientId: viewer, body: 'hello' };
  const notifying = { notificationsEnabled: true, expoProjectId: viewer };
  const replying = { notificationsEnabled: false, expoProjectId: null, repliesEnabled: true };
  function setup({
    features,
    replay = false,
    replyToMessageId,
    missingTarget = false,
  }: {
    features?: typeof notifying | typeof replying;
    replay?: boolean;
    replyToMessageId?: string;
    missingTarget?: boolean;
  } = {}) {
    const message = {
      id: conversation,
      conversationId: conversation,
      senderId: viewer,
      ...input,
      sequence: 1,
      createdAt: new Date(),
    };
    const match = {
      id: conversation,
      firstUserId: viewer,
      secondUserId: '10000000-0000-4000-8000-000000000003',
      lastMessageSequence: 0,
      unmatchedAt: null,
    };
    const selected = [[match], [{ id: viewer }], [match], replay ? [message] : []];
    const select = () => {
      const chain = {
        from: () => chain,
        where: () => chain,
        orderBy: () => chain,
        limit: () => Promise.resolve(selected.shift()),
        for: () => Promise.resolve(selected.shift()),
      };
      return chain;
    };
    const insert = vi.fn((table: unknown) => ({
      values: vi.fn(() =>
        table === messages ? { returning: () => Promise.resolve([message]) } : Promise.resolve(),
      ),
    }));
    const { transactionOnly, transaction, queries } = recordDatabase(
      (sql) => {
        if (sql.includes('count(*)')) return [{ count: 0 }];
        if (sql.includes('message_replies')) return [{ replyToMessageId }];
        return missingTarget && sql.includes('select id from messages') ? [] : [{}];
      },
      { select, insert, update: () => ({ set: () => ({ where: () => Promise.resolve() }) }) },
    );
    return {
      repository: createMessagingRepository(transactionOnly, features),
      transaction,
      insert,
      queried: (text: string) => queries.filter((query) => query.sql.includes(text)),
    };
  }
  it('adds recipient intents inside the message transaction, not after committing it', async () => {
    const test = setup({ features: notifying });
    await test.repository.send(viewer, conversation, input);
    expect(test.queried('insert into message_notification_jobs')).toHaveLength(1);
    expect(test.transaction).toHaveBeenCalledTimes(1);
  });
  it('does not replay notifications on a sender/clientId retry', async () => {
    const test = setup({ features: notifying, replay: true });
    await test.repository.send(viewer, conversation, input);
    expect(test.queried('message_notification_jobs')).toEqual([]);
  });
  it('never touches notification tables when the migration feature is off', async () => {
    const test = setup();
    await test.repository.send(viewer, conversation, input);
    expect(test.queried('message_notification_jobs')).toEqual([]);
  });
  it('rejects a reply before touching unprepared tables when disabled', async () => {
    const test = setup();
    await expect(
      test.repository.send(viewer, conversation, { ...input, replyToMessageId: conversation }),
    ).rejects.toMatchObject({ status: 503 });
    expect(test.queried('message_replies')).toEqual([]);
  });
  it('never reads reaction state or its outbox when the feature is disabled', async () => {
    const test = setup();
    expect(await test.repository.claimInteractionEvents()).toEqual([]);
    await expect(
      test.repository.setReaction(viewer, conversation, viewer, {
        reaction: 'HEART',
        expectedRevision: 0,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect([
      ...test.queried('message_reactions'),
      ...test.queried('message_interaction_events'),
    ]).toEqual([]);
  });
  it('rejects reuse of a saved intent with a different reply target', async () => {
    const test = setup({ features: replying, replay: true, replyToMessageId: conversation });
    await expect(test.repository.send(viewer, conversation, input)).rejects.toMatchObject({
      status: 409,
    });
  });
  it('returns an identical reply replay without new writes or quota checks', async () => {
    const test = setup({ features: replying, replay: true, replyToMessageId: viewer });
    await test.repository.send(viewer, conversation, { ...input, replyToMessageId: viewer });
    expect(test.insert).not.toHaveBeenCalled();
    expect(test.queried('count(*)')).toEqual([]);
  });
  it('rejects a target outside this conversation before inserting a message', async () => {
    const test = setup({ features: replying, missingTarget: true });
    await expect(
      test.repository.send(viewer, conversation, { ...input, replyToMessageId: viewer }),
    ).rejects.toMatchObject({ status: 422 });
    expect(test.insert).not.toHaveBeenCalled();
    expect(test.queried('conversation_id =')).not.toEqual([]);
  });
});
