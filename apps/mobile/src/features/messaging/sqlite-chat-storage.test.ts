/// <reference types="node" />
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import * as SQLite from 'expo-sqlite';
import {
  clientId,
  conversation as summary,
  message as sent,
  owner,
} from './messaging-test-support';
import { cachedChatOwner, forgetChatAccounts, openChatStorage } from './sqlite-chat-storage';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));
const { id } = summary;
const message = sent();
const pending = {
  conversationId: id,
  clientId,
  body: message.body,
  createdAt: message.createdAt,
  failure: null,
};
describe('chat storage SQL against a real SQLite engine', () => {
  let database: DatabaseSync;
  beforeEach(() => {
    database = new DatabaseSync(':memory:');
    // Only the asynchronous Expo/native bridge is replaced; SQL and transactions execute for real.
    const bridge = {
      execAsync: (sql: string) => {
        database.exec(sql);
        return Promise.resolve();
      },
      runAsync: (sql: string, ...values: SQLInputValue[]) =>
        Promise.resolve(database.prepare(sql).run(...values)),
      getFirstAsync: (sql: string, ...values: SQLInputValue[]) =>
        Promise.resolve(database.prepare(sql).get(...values) ?? null),
      getAllAsync: (sql: string, ...values: SQLInputValue[]) =>
        Promise.resolve(database.prepare(sql).all(...values)),
      withExclusiveTransactionAsync: async (task: (tx: SQLite.SQLiteDatabase) => Promise<void>) => {
        database.exec('BEGIN IMMEDIATE');
        try {
          await task(bridge as unknown as SQLite.SQLiteDatabase);
          database.exec('COMMIT');
        } catch (failure: unknown) {
          database.exec('ROLLBACK');
          throw failure;
        }
      },
      closeAsync: () => Promise.resolve(),
    };
    jest
      .mocked(SQLite.openDatabaseAsync)
      .mockResolvedValue(bridge as unknown as SQLite.SQLiteDatabase);
  });
  afterEach(() => database.close());
  const count = (table: string) =>
    database.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count;
  it('upgrades old outgoing rows without losing intents and persists reply context across restart', async () => {
    database.exec(
      'CREATE TABLE chat_outgoing (owner TEXT NOT NULL, conversation_id TEXT NOT NULL, client_id TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, failure TEXT, PRIMARY KEY(owner, client_id))',
    );
    database
      .prepare('INSERT INTO chat_outgoing VALUES (?,?,?,?,?,?)')
      .run(owner, id, clientId, pending.body, pending.createdAt, null);
    const first = await openChatStorage(owner);
    expect((await first.read(id)).outgoing).toEqual([pending]);
    await first.remove(clientId);
    const replyTo = { messageId: owner, senderId: owner, excerpt: 'A saved thought' };
    await first.enqueue({ ...pending, replyTo });
    await first.saveCapabilities(id, { replies: true, reactions: false });
    await first.saveMessages(id, [message]);
    await first.saveContexts(id, [{ messageId: owner, revision: 0, replyTo, reactions: [] }]);
    await first.enqueue({ ...pending, replyTo });
    await first.close(false);
    const second = await openChatStorage(owner);
    expect((await second.read(id)).outgoing[0]?.replyTo).toEqual(replyTo);
    expect((await second.read(id)).contexts[0]?.replyTo).toEqual(replyTo);
    await second.clear(id);
    expect((await second.read(id)).contexts).toEqual([]);
    await second.close(false);
  });
  it('hydrates only the signed-in account mapping and recent cached inbox', async () => {
    const storage = await openChatStorage(owner, 'clerk-test-owner');
    await storage.saveConversations([summary]);
    expect(await storage.cachedConversations()).toEqual([summary]);
    await storage.close(false);
    expect(await cachedChatOwner('clerk-test-owner')).toBe(owner);
    expect(await cachedChatOwner('clerk-other')).toBeNull();
    await forgetChatAccounts();
    expect(await cachedChatOwner('clerk-test-owner')).toBeNull();
  });
  it('treats cache rows from an older app version as misses without touching unsent intent', async () => {
    const storage = await openChatStorage(owner, 'clerk-test-owner');
    await storage.saveConversations([summary]);
    await storage.saveMessages(id, [message]);
    await storage.saveCapabilities(id, { replies: true, reactions: false });
    await storage.enqueue(pending);
    // Simulate rows an incompatible build wrote: a missing required field and unreadable JSON.
    database.prepare('UPDATE chat_conversations SET summary = ?').run('{"id":"legacy"}');
    database.prepare('UPDATE chat_features SET capabilities = ?').run('not json');
    database.prepare('UPDATE chat_messages SET created_at = ?').run('yesterday');

    expect(await storage.cachedConversations()).toEqual([]);
    expect(await storage.read(id)).toMatchObject({
      conversation: null,
      messages: [],
      capabilities: null,
      outgoing: [pending],
    });
    await storage.close(false);
  });
  it('persists outgoing intent across reopening and atomically replaces it with a confirmed message', async () => {
    const first = await openChatStorage(owner);
    await first.enqueue(pending);
    await first.close(false);
    const second = await openChatStorage(owner);
    expect((await second.read(id)).outgoing).toEqual([pending]);
    await second.saveMessages(id, [message]);
    await second.saveMessages(id, [message]);
    expect(await second.read(id)).toMatchObject({ outgoing: [], messages: [message] });
    await second.close(false);
  });
  it('purges incompatible accounts, guards closed sessions, and clears history on logout', async () => {
    const first = await openChatStorage(owner);
    await first.enqueue(pending);
    await first.saveMessages(id, [message]);
    await first.close(false);
    await expect(first.enqueue(pending)).rejects.toThrow('closed');
    const other = await openChatStorage(clientId);
    expect((await other.read(id)).messages).toEqual([]);
    expect(count('chat_messages')).toBe(0);
    await other.enqueue(pending);
    await other.close(true);
    expect(count('chat_outgoing')).toBe(0);
  });
  it('bounds the persisted cache without truncating pending sends', async () => {
    const storage = await openChatStorage(owner);
    await storage.enqueue(pending);
    const rows = Array.from({ length: 250 }, (_, index) => ({
      ...message,
      id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      clientId: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      sequence: index + 1,
    }));
    await storage.saveMessages(id, rows);
    expect((await storage.read(id)).messages).toHaveLength(200);
    expect((await storage.read(id)).outgoing).toEqual([pending]);
    await storage.close(true);
  });
});
