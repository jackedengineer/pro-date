import { describe, expect, it, vi } from 'vitest';
import {
  buildNotificationSettingsUpdate,
  buildConversationNotificationUpdate,
  buildCancelNotificationJobs,
  createNotificationPreferencesRepository,
} from '../src/notification-preferences-repository.js';
import { compile, recordDatabase } from './recording-database.js';
const owner = '10000000-0000-4000-8000-000000000001';
const conversation = '10000000-0000-4000-8000-000000000002';
function setup(rows: unknown[][]) {
  const lock = {
    from: () => lock,
    where: () => lock,
    orderBy: () => lock,
    for: vi.fn().mockResolvedValue([]),
  };
  return { lock, ...recordDatabase(rows, { select: () => lock }) };
}
describe('notification preference persistence', () => {
  it('does not create a row or advance a revision for the absent unpaused default', async () => {
    const { database, execute, lock } = setup([]);
    await expect(
      createNotificationPreferencesRepository(database).saveSettings(owner, false),
    ).resolves.toEqual({ isPaused: false, revision: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(lock.for).toHaveBeenCalledWith('update');
  });
  it('persists a pause and cancels pending jobs in the same transaction callback', async () => {
    const paused = { isPaused: true, revision: 1 };
    const { transactionOnly, transaction, execute } = setup([[], [paused], []]);
    await expect(
      createNotificationPreferencesRepository(transactionOnly).saveSettings(owner, true),
    ).resolves.toEqual(paused);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(3);
  });
  it('upserts desired states without bumping revisions on equivalent retries', () => {
    for (const query of [
      buildNotificationSettingsUpdate(owner, true),
      buildConversationNotificationUpdate(owner, conversation, false),
    ]) {
      const compiled = compile(query);
      expect(compiled.sql).toContain('on conflict');
      expect(compiled.sql).toContain('is distinct from');
      expect(compiled.sql).not.toContain(owner);
      expect(compiled.params).toContain(owner);
    }
  });
  it('cancels only unsubmitted work for the authenticated recipient and optional chat', () => {
    const compiled = compile(buildCancelNotificationJobs(owner, conversation));
    expect(compiled.sql).toContain("status in ('PENDING', 'LEASED')");
    expect(compiled.sql).toContain('recipient_id');
    expect(compiled.sql).toContain('conversation_id');
    expect(compiled.params).toContain(owner);
    expect(compiled.params).toContain(conversation);
    expect(compiled.sql).toContain('claim_id = null');
    expect(compiled.sql).not.toContain('notification_attempts');
  });
});
