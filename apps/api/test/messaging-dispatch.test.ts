import type { MessagingRepository } from '@pro-date/database';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { startRealtime } from './realtime-support.js';

type Event = Awaited<ReturnType<MessagingRepository['claimEvents']>>[number];
/** Holds a repository call open: `hold` reports that it was entered, then waits for `release`. */
function gate() {
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => (enter = resolve));
  const released = new Promise<void>((resolve) => (release = resolve));
  // Shutdown waits for a held call, so a failed test must still let it go.
  onTestFinished(release);
  const hold = () => {
    enter();
    return released;
  };
  return { entered, hold, release };
}
function event(sequence: number): Event {
  return {
    messageId: `10000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
    conversationId: '20000000-0000-4000-8000-000000000001',
    firstUserId: '30000000-0000-4000-8000-000000000001',
    secondUserId: '30000000-0000-4000-8000-000000000002',
    sequence,
  };
}
const events = (count: number) => Array.from({ length: count }, (_, index) => event(index + 1));
const nextImmediate = () => new Promise<void>((resolve) => setImmediate(resolve));
async function setup(queue: Event[]) {
  const completed: string[] = [];
  const repository = {
    claimEvents: vi.fn(() => Promise.resolve(queue.splice(0, 50))),
    canAccess: vi.fn(() => Promise.resolve(true)),
    completeEvent: (id: string) => {
      completed.push(id);
      return Promise.resolve();
    },
  };
  const { realtime } = await startRealtime({
    repository,
    authenticate: () =>
      Promise.resolve({ userId: event(1).firstUserId, expiresAt: Date.now() + 60_000 }),
  });
  return { completed, repository, realtime };
}

describe('bounded realtime outbox draining', () => {
  it('drains a commit arriving during dispatch without waiting for the recovery timer', async () => {
    const queue = [event(1)];
    const { completed, repository, realtime } = await setup(queue);
    const access = gate();
    repository.canAccess.mockImplementation(() => access.hold().then(() => true));
    const first = realtime.flush();
    await access.entered;
    queue.push(event(2));
    const second = realtime.flush();
    access.release();
    await Promise.all([first, second]);
    expect(completed).toEqual([event(1).messageId, event(2).messageId]);
    expect(queue).toEqual([]);
  });

  it('drains a multi-page committed backlog without waiting between claim pages', async () => {
    const queue = events(125);
    const { completed, realtime } = await setup(queue);
    await realtime.flush();
    expect(completed).toEqual(events(125).map((row) => row.messageId));
    expect(queue).toEqual([]);
  });

  it('remembers a commit arriving while an empty claim is in flight', async () => {
    const queue: Event[] = [];
    const { completed, repository, realtime } = await setup(queue);
    const claim = gate();
    repository.claimEvents.mockImplementationOnce(async () => {
      const rows = queue.splice(0, 50);
      await claim.hold();
      return rows;
    });
    const pending = realtime.flush();
    await claim.entered;
    queue.push(event(1));
    const next = realtime.flush();
    claim.release();
    await Promise.all([pending, next]);
    expect(completed).toEqual([event(1).messageId]);
  });

  it('coalesces concurrent flushes into one worker and acknowledges each event once', async () => {
    const queue = events(2);
    const { completed, repository, realtime } = await setup(queue);
    const claim = gate();
    let claimsInFlight = 0;
    let maximum = 0;
    repository.claimEvents.mockImplementation(async () => {
      claimsInFlight++;
      maximum = Math.max(maximum, claimsInFlight);
      const rows = queue.splice(0, 50);
      await claim.hold();
      claimsInFlight--;
      return rows;
    });
    const pending = realtime.flush();
    await claim.entered;
    const concurrent = Array.from({ length: 20 }, () => realtime.flush());
    claim.release();
    await Promise.all([pending, ...concurrent]);
    expect(maximum).toBe(1);
    expect(completed).toEqual([event(1).messageId, event(2).messageId]);
  });

  it('yields after a finite group of claim pages and continues a larger backlog', async () => {
    const { completed, realtime } = await setup(events(450));
    // This callback was queued before any continuation, so it observes the yield.
    const yielded = nextImmediate().then(() => completed.length);
    await realtime.flush();
    expect(completed).toHaveLength(200);
    expect(await yielded).toBe(200);
    await vi.waitFor(() => expect(completed).toEqual(events(450).map((row) => row.messageId)));
  });

  it('stops claiming an empty queue instead of scheduling a hot loop', async () => {
    const { repository, realtime } = await setup([]);
    await realtime.flush();
    await nextImmediate();
    expect(repository.claimEvents).toHaveBeenCalledTimes(1);
  });

  it('defers failed claims without spinning and allows a later recovery flush', async () => {
    const { completed, repository, realtime } = await setup([event(1)]);
    repository.claimEvents.mockRejectedValueOnce(new Error('Fixture repository unavailable'));
    await realtime.flush();
    await nextImmediate();
    expect(repository.claimEvents).toHaveBeenCalledTimes(1);
    expect(completed).toEqual([]);
    await realtime.flush();
    expect(completed).toEqual([event(1).messageId]);
  });

  it('does not publish or acknowledge after shutdown begins during authorization', async () => {
    const { completed, repository, realtime } = await setup([event(1)]);
    const access = gate();
    repository.canAccess.mockImplementation(() => access.hold().then(() => true));
    const pending = realtime.flush();
    await access.entered;
    const closing = realtime.close();
    access.release();
    await Promise.all([pending, closing]);
    expect(completed).toEqual([]);
  });

  it('cancels a scheduled continuation on shutdown', async () => {
    const queue = events(250);
    const { completed, realtime } = await setup(queue);
    await realtime.flush();
    await realtime.close();
    await nextImmediate();
    await realtime.flush();
    expect(completed).toHaveLength(200);
    expect(queue).toHaveLength(50);
  });
});
