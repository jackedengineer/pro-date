import type { Message } from '@pro-date/contracts';
import type { MessagingRepository } from '@pro-date/database';
import { describe, expect, it, vi } from 'vitest';
import { createMessagingService } from '../src/messaging/messaging-service.js';

const viewer = '10000000-0000-4000-8000-000000000001';
const id = '10000000-0000-4000-8000-000000000002';
const message = (sequence: number): Message => ({
  id,
  conversationId: id,
  senderId: viewer,
  clientId: id,
  sequence,
  body: 'Hello',
  createdAt: '2026-10-08T00:00:00.000Z',
});
function setup(rows: Message[], latestSequence: number) {
  const history = vi.fn().mockResolvedValue({ rows, latestSequence });
  const repository = { history } as unknown as MessagingRepository;
  return {
    history,
    service: createMessagingService(repository, () => 'https://example.com/photo'),
  };
}
describe('ordered messaging history', () => {
  it('returns ascending display order, with a cursor bound to both account and conversation', async () => {
    const { history, service } = setup([message(3), message(2), message(1)], 3);
    const page = await service.history(viewer, id, { limit: 2 });
    expect(page.data.map((row) => row.sequence)).toEqual([2, 3]);
    expect(page.olderCursor).not.toBeNull();
    const older = { limit: 2, cursor: page.olderCursor! };
    const invalid = { code: 'INVALID_CURSOR' };
    await expect(service.history(id, id, older)).rejects.toMatchObject(invalid);
    await expect(service.history(viewer, viewer, older)).rejects.toMatchObject(invalid);
    expect(history).toHaveBeenCalledTimes(1);
  });
  it('advances delta pages only through the returned sequence, not the final database watermark', async () => {
    const { service } = setup([message(2), message(3), message(4)], 7);
    expect(await service.history(viewer, id, { limit: 2, afterSequence: 1 })).toMatchObject({
      nextAfterSequence: 3,
      latestSequence: 7,
      olderCursor: null,
    });
  });
});
