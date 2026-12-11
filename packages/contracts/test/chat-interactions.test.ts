import { describe, expect, it } from 'vitest';
import {
  chatCapabilitiesSchema,
  messageContextQuerySchema,
  messageContextSchema,
  sendMessageSchema,
  setMessageReactionSchema,
} from '../src/messaging.js';

const id = '10000000-0000-4000-8000-000000000001';
describe('bounded chat extensions', () => {
  it('accepts a reply identifier but never client-authored quoted text or actors', () => {
    const reply = { clientId: id, body: 'hello', replyToMessageId: id };
    expect(sendMessageSchema.parse(reply)).toEqual(reply);
    const forged = { clientId: id, body: 'hello', replyTo: { excerpt: 'forged' } };
    expect(sendMessageSchema.safeParse(forged).success).toBe(false);
  });
  it('bounds and deduplicates explicit context batches', () => {
    expect(messageContextQuerySchema.parse({ ids: id }).ids).toEqual([id]);
    for (const ids of ['', `${id},${id}`, Array(51).fill(id).join(','), 'not-an-id'])
      expect(messageContextQuerySchema.safeParse({ ids }).success).toBe(false);
  });
  it('requires a curated desired reaction and a nonnegative expected version', () => {
    const heart = { reaction: 'HEART', expectedRevision: 0 };
    expect(setMessageReactionSchema.parse(heart)).toEqual(heart);
    expect(
      setMessageReactionSchema.safeParse({ reaction: null, expectedRevision: 1 }).success,
    ).toBe(true);
    for (const value of [
      { ...heart, reaction: 'custom' },
      { ...heart, expectedRevision: -1 },
      { ...heart, userId: id },
    ])
      expect(setMessageReactionSchema.safeParse(value).success).toBe(false);
  });
  it('keeps context explicit and bounded, separate from a message sequence', () => {
    const capabilities = { replies: false, reactions: false };
    expect(chatCapabilitiesSchema.parse(capabilities)).toEqual(capabilities);
    const context = { messageId: id, revision: 0, replyTo: null, reactions: [] };
    expect(messageContextSchema.parse(context)).toEqual(context);
    expect(messageContextSchema.parse({ ...context, sequence: 10 })).not.toHaveProperty('sequence');
  });
});
