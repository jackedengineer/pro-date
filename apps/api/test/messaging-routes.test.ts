import { apiErrorResponseSchema, messageResponseSchema } from '@pro-date/contracts';
import { DiscoveryError } from '@pro-date/database';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { MessagingService } from '../src/messaging/messaging-service.js';
import { createTestApp } from './app-support.js';

const viewerId = '10000000-0000-4000-8000-000000000001';
const id = '10000000-0000-4000-8000-000000000002';
const messagesPath = `/v1/conversations/${id}/messages`;
const reactionPath = `${messagesPath}/${id}/reaction`;
const message = {
  id,
  conversationId: id,
  senderId: viewerId,
  clientId: id,
  sequence: 1,
  body: 'Hello there.',
  createdAt: '2026-10-08T12:00:00.000Z',
};
function setup(subject: string | null = 'clerk-test') {
  const service: MessagingService = {
    interactionChanges: vi.fn().mockResolvedValue({ data: [], latestRevision: 0, nextRevision: 0 }),
    setReaction: vi.fn().mockResolvedValue({
      messageId: id,
      revision: 1,
      replyTo: null,
      reactions: [{ userId: viewerId, reaction: 'HEART', revision: 1 }],
    }),
    capabilities: vi.fn().mockResolvedValue({ replies: true, reactions: false }),
    contexts: vi.fn().mockResolvedValue({ data: [], revision: 0 }),
    conversations: vi.fn().mockResolvedValue({ data: [], nextCursor: null }),
    conversation: vi.fn(),
    history: vi.fn().mockResolvedValue({
      data: [],
      olderCursor: null,
      nextAfterSequence: null,
      latestSequence: 0,
    }),
    send: vi.fn().mockResolvedValue(message),
    unmatch: vi.fn(),
  };
  const app = createTestApp({
    resolveClerkSubject: () => subject,
    findCurrentUser: vi.fn().mockResolvedValue({
      id: viewerId,
      onboardingStatus: 'COMPLETE',
      onboardingStep: 'COMPLETE',
    }),
    messagingService: service,
  });
  return { app, service };
}
describe('private messaging routes', () => {
  it('rejects forged reaction ownership, custom emoji and unbounded change cursors', async () => {
    const { app, service } = setup();
    const heart = { reaction: 'HEART', expectedRevision: 0 };
    for (const forged of [
      { ...heart, userId: id },
      { ...heart, reaction: 'CUSTOM' },
    ])
      await request(app).put(reactionPath).send(forged).expect(422);
    await request(app).put(reactionPath).send(heart).expect(200);
    expect(service.setReaction).toHaveBeenCalledExactlyOnceWith(viewerId, id, id, heart);
    const changesPath = `/v1/conversations/${id}/interaction-changes?afterRevision=0`;
    await request(app).get(`${changesPath}&limit=500`).expect(422);
    await request(app).get(changesPath).expect(200);
    await request(setup(null).app)
      .put(reactionPath)
      .send({ reaction: null, expectedRevision: 1 })
      .expect(401);
  });
  it('authenticates opt-in context and validates bounded IDs before service access', async () => {
    const anonymous = setup(null);
    await request(anonymous.app).get(`/v1/conversations/${id}/capabilities`).expect(401);
    await request(anonymous.app)
      .get(`/v1/conversations/${id}/message-context?ids=${id}`)
      .expect(401);
    const { app, service } = setup();
    await request(app).get(`/v1/conversations/${id}/capabilities`).expect(200);
    await request(app).get(`/v1/conversations/${id}/message-context?ids=${id}`).expect(200);
    await request(app).get(`/v1/conversations/${id}/message-context?ids=invalid`).expect(422);
    expect(service.contexts).toHaveBeenCalledExactlyOnceWith(viewerId, id, [id]);
  });
  it('requires Clerk authentication for history, send, and inbox', async () => {
    const { app, service } = setup(null);
    await request(app).get('/v1/conversations').expect(401);
    await request(app).get(messagesPath).expect(401);
    await request(app).post(messagesPath).send({ clientId: id, body: 'Hello' }).expect(401);
    expect(service.send).not.toHaveBeenCalled();
  });
  it('takes sender only from verified identity and rejects forged fields', async () => {
    const { app, service } = setup();
    await request(app)
      .post(messagesPath)
      .send({ clientId: id, body: 'Hello', senderId: id })
      .expect(422);
    const response = await request(app)
      .post(messagesPath)
      .send({ clientId: id, body: ' Hello there. ' })
      .expect(200);
    expect(messageResponseSchema.parse(response.body).data).toEqual(message);
    expect(service.send).toHaveBeenCalledWith(viewerId, id, { clientId: id, body: 'Hello there.' });
  });
  it('rejects invalid IDs and invalid pagination before repository access', async () => {
    const { app, service } = setup();
    await request(app).get('/v1/conversations/not-a-uuid/messages').expect(422);
    await request(app).get(`${messagesPath}?limit=500`).expect(422);
    expect(service.history).not.toHaveBeenCalled();
  });
  it('returns a safe unavailable error for non-members, blocks, or unmatch', async () => {
    const { app, service } = setup();
    vi.mocked(service.history).mockRejectedValue(
      new DiscoveryError('NOT_FOUND', 404, 'This conversation is no longer available.'),
    );
    const response = await request(app).get(messagesPath).expect(404);
    expect(apiErrorResponseSchema.parse(response.body).error.code).toBe('NOT_FOUND');
  });
  it('unmatches only as the authenticated member', async () => {
    const { app, service } = setup();
    await request(app).delete(`/v1/conversations/${id}`).expect(200);
    expect(service.unmatch).toHaveBeenCalledWith(viewerId, id);
  });
});
