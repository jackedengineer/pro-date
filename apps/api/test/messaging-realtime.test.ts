import type { Socket } from 'socket.io-client';
import { describe, expect, it, vi } from 'vitest';

import { startRealtime } from './realtime-support.js';

const first = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const conversationId = '10000000-0000-4000-8000-000000000003';

interface Session {
  userId: string;
  expiresAt: number;
}
const session = (userId: string, lifetimeMs = 60_000): Session => ({
  userId,
  expiresAt: Date.now() + lifetimeMs,
});
const authenticateFirst = () => Promise.resolve(session(first));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function socketEvent(socket: Socket, event: string) {
  return new Promise<unknown[]>((resolve) =>
    socket.once(event, (...args: unknown[]) => resolve(args)),
  );
}
/** Credential verification that stays pending until the test settles it. */
function slowAuthentication() {
  let settle: (value: Session) => void = () => {};
  const authenticate = vi.fn(
    () =>
      new Promise<Session>((resolve) => {
        settle = resolve;
      }),
  );
  return { authenticate, settle: () => settle(session(first)) };
}

describe('authenticated realtime hints', () => {
  it('delivers body-free interaction hints without creating new-message events', async () => {
    const completeInteractionEvent = vi.fn();
    const { realtime, connect } = await startRealtime({
      repository: {
        claimInteractionEvents: vi
          .fn()
          .mockResolvedValueOnce([
            { conversationId, revision: 9, firstUserId: first, secondUserId: second },
          ])
          .mockResolvedValue([]),
        canAccess: vi.fn().mockResolvedValue(true),
        completeInteractionEvent,
      },
      interactionsEnabled: true,
      authenticate: authenticateFirst,
    });
    const client = connect(first);
    await socketEvent(client, 'connect');
    const messageHint = vi.fn();
    client.on('conversation:changed', messageHint);
    const received = socketEvent(client, 'conversation:interactions-changed');
    await realtime.flush();
    expect(await received).toEqual([{ conversationId, revision: 9 }]);
    expect(completeInteractionEvent).toHaveBeenCalledWith(conversationId, 9);
    expect(messageHint).not.toHaveBeenCalled();
  });
  it('releases reservations when transport closes during middleware and never admits late credentials', async () => {
    const { authenticate, settle } = slowAuthentication();
    const { realtime, connect } = await startRealtime({ authenticate });
    const client = connect(first);
    await vi.waitFor(() => expect(realtime.admissionSnapshot().verifications).toBe(1));
    client.disconnect();
    await sleep(20);
    expect(realtime.admissionSnapshot().verifications).toBe(1);
    settle();
    await vi.waitFor(() => expect(realtime.admissionSnapshot().verifications).toBe(0));
    expect(realtime.admissionSnapshot().sockets).toBe(0);
  });
  it('times out slow authentication without releasing unresolved verification or accepting late success', async () => {
    const { authenticate, settle } = slowAuthentication();
    const { realtime, connect } = await startRealtime({
      authenticate,
      authTimeoutMs: 30,
      admissionLimits: { maxVerifications: 1 },
    });
    const one = connect(first);
    const [failure] = await socketEvent(one, 'connect_error');
    expect(failure).toMatchObject({ data: { code: 'AUTH_TIMEOUT' } });
    const [busy] = await socketEvent(connect(first), 'connect_error');
    expect(busy).toMatchObject({ data: { code: 'SERVER_BUSY' } });
    expect(authenticate).toHaveBeenCalledTimes(1);
    settle();
    await sleep(15);
    expect(one.connected).toBe(false);
    expect(realtime.admissionSnapshot().verifications).toBe(0);
    expect(realtime.admissionSnapshot().sockets).toBe(0);
  });
  it('releases account reservations on disconnect and rejects excess sockets', async () => {
    const { realtime, connect, close } = await startRealtime({
      authenticate: authenticateFirst,
      admissionLimits: { maxAccountSockets: 1 },
    });
    const one = connect(first);
    await socketEvent(one, 'connect');
    const [busy] = await socketEvent(connect(first), 'connect_error');
    expect(busy).toMatchObject({ data: { code: 'SERVER_BUSY' } });
    one.disconnect();
    await vi.waitFor(() => expect(realtime.admissionSnapshot().sockets).toBe(0));
    const three = connect(first);
    await socketEvent(three, 'connect');
    expect(three.connected).toBe(true);
    await close();
    expect(realtime.admissionSnapshot().sockets).toBe(0);
  });
  it('rejects expired socket sessions', async () => {
    const { connect } = await startRealtime({
      authenticate: () => Promise.resolve(session(first, -1)),
    });
    const client = connect(first);
    await socketEvent(client, 'connect_error');
    expect(client.connected).toBe(false);
  });
  it('delivers privacy-minimized hints only to authenticated members and suppresses a blocked event', async () => {
    const claimEvents = vi.fn().mockResolvedValue([]);
    const canAccess = vi.fn().mockResolvedValue(true);
    const completeEvent = vi.fn();
    const { realtime, connect } = await startRealtime({
      repository: { claimEvents, canAccess, completeEvent },
      authenticate: (token) => {
        if (token !== first && token !== second) throw new Error('Invalid test credential.');
        return Promise.resolve(session(token));
      },
    });
    const one = connect(first);
    const two = connect(second);
    const stranger = connect('invalid');
    await Promise.all([
      socketEvent(one, 'connect'),
      socketEvent(two, 'connect'),
      socketEvent(stranger, 'connect_error'),
    ]);
    expect(stranger.connected).toBe(false);
    const event = {
      messageId: conversationId,
      conversationId,
      sequence: 1,
      firstUserId: first,
      secondUserId: second,
    };
    claimEvents.mockResolvedValueOnce([event]);
    const incoming = Promise.all([
      socketEvent(one, 'conversation:changed'),
      socketEvent(two, 'conversation:changed'),
    ]);
    await realtime.flush();
    expect(await incoming).toEqual([
      [{ conversationId, sequence: 1 }],
      [{ conversationId, sequence: 1 }],
    ]);
    const listener = vi.fn();
    two.on('conversation:changed', listener);
    claimEvents.mockResolvedValueOnce([{ ...event, sequence: 2 }]);
    canAccess.mockResolvedValue(false);
    await realtime.flush();
    await sleep(30);
    expect(listener).not.toHaveBeenCalled();
    expect(completeEvent).toHaveBeenCalledWith(conversationId);
  });
});

describe('realtime session refresh', () => {
  async function startClient(
    authenticate: (token: string) => Promise<Session>,
    handshakeToken: string,
    refreshIntervalMs = 0,
  ) {
    const { realtime, connect } = await startRealtime({ authenticate, refreshIntervalMs });
    const client = connect(handshakeToken);
    await socketEvent(client, 'connect');
    return {
      client,
      realtime,
      refresh: (token: unknown) => client.timeout(2000).emitWithAck('auth:refresh', token),
    };
  }

  it('closes a socket whose token expires without a refresh', async () => {
    const { client } = await startClient(() => Promise.resolve(session(first, 150)), 'short');
    expect((await socketEvent(client, 'disconnect'))[0]).toBe('io server disconnect');
  });

  it('keeps the socket open past the first token when the client refreshes in time', async () => {
    const longLived = session(first);
    const { client, realtime, refresh } = await startClient(
      (token) => Promise.resolve(token === 'fresh' ? longLived : session(first, 300)),
      'short',
    );
    await expect(refresh('fresh')).resolves.toEqual({ ok: true, expiresAt: longLived.expiresAt });
    await sleep(500);
    expect(client.connected).toBe(true);
    expect(realtime.admissionSnapshot().verifications).toBe(0);
  });

  it("refuses another account's token and closes the socket", async () => {
    const { client, refresh } = await startClient(
      (token) => Promise.resolve(session(token === 'someone-else' ? second : first)),
      'mine',
    );
    const closed = socketEvent(client, 'disconnect');
    await expect(refresh('someone-else')).resolves.toEqual({ ok: false, code: 'AUTH_REQUIRED' });
    expect((await closed)[0]).toBe('io server disconnect');
  });

  it('rejects malformed and too-frequent refreshes without verifying them', async () => {
    const authenticate = vi.fn(authenticateFirst);
    const { client, refresh } = await startClient(authenticate, 'mine', 60_000);
    await expect(refresh(42)).resolves.toEqual({ ok: false, code: 'AUTH_REQUIRED' });
    await expect(refresh('fresh')).resolves.toMatchObject({ ok: true });
    await expect(refresh('again')).resolves.toEqual({ ok: false, code: 'RATE_LIMITED' });
    expect(authenticate).toHaveBeenCalledTimes(2);
    expect(client.connected).toBe(true);
  });
});
