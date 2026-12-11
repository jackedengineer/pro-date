import { describe, expect, it } from 'vitest';
import {
  buildEnqueueNotifications,
  buildNotificationEligibility,
  createNotificationJobRepository,
  type NotificationAttempt,
} from '../src/notification-job-repository.js';
import { compile, recordDatabase } from './recording-database.js';

const message = '10000000-0000-4000-8000-000000000001';
const recipient = '10000000-0000-4000-8000-000000000002';
const project = '10000000-0000-4000-8000-000000000003';
const attempt: NotificationAttempt = {
  jobId: message,
  claimId: recipient,
  attemptId: project,
  attemptNumber: 2,
  deviceId: recipient,
  deviceGeneration: 3,
  token: 'private-token',
  expiresAt: new Date(86400000),
  createdAt: new Date(0),
  payload: {
    version: 1,
    type: 'CHAT_MESSAGE',
    conversationId: project,
    messageId: message,
    recipientId: recipient,
  },
};
const claim = { id: message, claimId: recipient };
function setup(rows?: unknown[][]) {
  const { database, queries } = recordDatabase(rows);
  return { repository: createNotificationJobRepository(database, project), queries };
}
describe('notification queue boundaries (no live PostgreSQL)', () => {
  it('persists a new attempt only after claim ownership and final eligibility, without a token snapshot', async () => {
    const test = setup([
      [{ id: message }],
      [{ ...attempt, ...attempt.payload, attemptNumber: 1 }],
      [],
      [],
      [{ id: project }],
    ]);
    const prepared = await test.repository.prepare(claim);
    expect(prepared).toMatchObject({
      attemptNumber: 2,
      attemptId: project,
      payload: attempt.payload,
      // The worker does arithmetic on both.
      expiresAt: attempt.expiresAt,
      createdAt: attempt.createdAt,
    });
    const insert = test.queries.find((query) =>
      query.sql.includes('insert into notification_attempts'),
    )!;
    expect(insert.params).not.toContain(attempt.token);
    expect(insert.params).toContain(2);
  });
  it('cancels an owned but ineligible job without an external attempt', async () => {
    const test = setup([[{ id: message }], [], []]);
    expect(await test.repository.prepare(claim)).toBeNull();
    expect(test.queries.at(-1)?.sql).toContain("status = 'CANCELLED'");
    expect(
      test.queries.some((query) => query.sql.includes('insert into notification_attempts')),
    ).toBe(false);
  });
  it('records late accepted receipts but fences job completion by claim and attempt number', async () => {
    const test = setup();
    await test.repository.finish(attempt, {
      outcome: 'ACCEPTED',
      errorCode: null,
      ticketId: 'ticket',
      nextAttemptAt: new Date(0),
    });
    const record = test.queries.find((query) =>
      query.sql.includes('update notification_attempts'),
    )!;
    const job = test.queries.find((query) =>
      query.sql.includes('update message_notification_jobs'),
    )!;
    expect(record.sql).toContain("outcome in ('STARTED', 'UNKNOWN') and ticket_id is null");
    expect(record.params).toContain('PENDING');
    expect(job.sql).toContain('claim_id =');
    expect(job.sql).toContain('attempt_count =');
    expect(job.sql).toContain('leased_until >');
    expect(job.params).toContain(attempt.claimId);
    expect(job.params).toContain(attempt.attemptNumber);
  });
  it('enqueues only current opted-in recipient devices, with revision snapshots and durable deduplication', () => {
    const query = compile(buildEnqueueNotifications(message, recipient, project));
    expect(query.sql).not.toContain(recipient);
    expect(query.params).toContain(recipient);
    expect(query.params).toContain(project);
    for (const text of [
      'is_enabled',
      'is_paused',
      'revoked_at is null',
      'expires_at >',
      'on conflict',
      'device_generation',
      'preference_revision',
      'settings_revision',
    ])
      expect(query.sql).toContain(text);
    expect(query.sql).not.toContain('message_outbox');
  });
  it('rechecks membership, block/unmatch, project and all eligibility generations', () => {
    const query = compile(buildNotificationEligibility(message, recipient, project));
    for (const text of [
      'user_blocks',
      'unmatched_at is null',
      'device_generation',
      'settings_revision',
      'preference_revision',
      'owner_id',
      'project_id',
      'onboarding_status',
      'leased_until >',
    ])
      expect(query.sql).toContain(text);
    expect(query.sql).not.toContain('body');
    expect(query.sql).not.toContain(message);
  });
  it('claims bounded due batches and fences with a new lease per job', async () => {
    const test = setup();
    await test.repository.claim();
    const text = test.queries.map((query) => query.sql).join('\n');
    expect(text).toContain('skip locked');
    expect(text).toContain('gen_random_uuid()');
    expect(text).toContain("status = 'PENDING'");
    expect(text).toContain('leased_until <=');
    expect(text).toContain('limit 4');
  });
  it('cannot start an external attempt after losing the claim', async () => {
    const test = setup([[]]);
    expect(await test.repository.prepare(claim)).toBeNull();
    expect(
      test.queries.some((query) => query.sql.includes('insert into notification_attempts')),
    ).toBe(false);
  });
  it('keeps housekeeping bounded and preserves unresolved accepted receipts', async () => {
    const test = setup();
    await test.repository.housekeep();
    const text = test.queries.map((query) => query.sql).join('\n');
    expect(text).toContain("interval '7 days'");
    expect(text).toContain("receipt_status = 'PENDING'");
    expect(text).toContain('limit 100');
    expect(text).not.toContain('delete from messages');
    expect(text).toContain('token = null');
    expect(text).toContain("outcome = 'UNKNOWN'");
    expect(text).toContain("a.outcome = 'STARTED'");
  });
  it('retires only the device generation that actually failed, never its replacement', async () => {
    const test = setup();
    await test.repository.retire(message, 7);
    const query = test.queries[0]!;
    expect(query.sql).toContain('generation =');
    expect(query.params).toContain(7);
    expect(query.sql).toContain('token = null');
  });
});
