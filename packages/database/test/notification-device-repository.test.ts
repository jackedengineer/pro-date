import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decideDeviceOperation,
  createNotificationDeviceRepository,
  type DeviceBinding,
} from '../src/notification-device-repository.js';
import { recordDatabase } from './recording-database.js';

const owner = '10000000-0000-4000-8000-000000000001';
const installation = '10000000-0000-4000-8000-000000000002';
const operation = '10000000-0000-4000-8000-000000000003';
const nextOwner = '10000000-0000-4000-8000-000000000004';
const secret = 'a'.repeat(64);
const hash = createHash('sha256').update(secret).digest('hex');
const now = new Date('2026-10-09T12:00:00.000Z');
const input = {
  bindingSecret: secret,
  expectedVersion: 1,
  operationId: operation,
  token: 'ExpoPushToken[fake-token]',
  platform: 'ios' as const,
  projectId: installation,
};
const binding: DeviceBinding = {
  installationId: installation,
  ownerId: owner,
  secretHash: hash,
  generation: 1,
  token: input.token,
  platform: input.platform,
  projectId: input.projectId,
  revokedAt: null,
  expiresAt: new Date(now.getTime() + 86400000),
  updatedAt: now,
  lastOperationId: installation,
  lastRequestHash: 'b'.repeat(64),
};
/** The owner registering with valid proof at version 1; each case overrides what it is about. */
const validRequest = {
  ownerId: owner,
  secretHash: hash,
  requestHash: 'c'.repeat(64),
  expectedVersion: 1,
  action: 'REGISTER' as 'REGISTER' | 'REVOKE',
};
function decide(row: DeviceBinding | null, overrides: Partial<typeof validRequest> = {}) {
  const request = { ...validRequest, ...overrides };
  return decideDeviceOperation(
    row,
    request.ownerId,
    request.secretHash,
    request.requestHash,
    { ...input, expectedVersion: request.expectedVersion },
    request.action,
  );
}
describe('installation authority', () => {
  it('creates only at version zero and rejects unknown revocations', () => {
    expect(decide(null, { expectedVersion: 0 })).toBe('CREATE');
    expect(() => decide(null)).toThrow('registration changed');
    expect(() => decide(null, { expectedVersion: 0, action: 'REVOKE' })).toThrow(
      'registration changed',
    );
  });
  it('requires binding proof as well as the acknowledged version', () => {
    expect(() => decide(binding, { secretHash: 'd'.repeat(64) })).toThrow('registration changed');
    expect(() => decide(binding, { expectedVersion: 0 })).toThrow('registration changed');
    expect(decide(binding, { ownerId: nextOwner })).toBe('WRITE');
    expect(() => decide(binding, { ownerId: nextOwner, action: 'REVOKE' })).toThrow(
      'registration changed',
    );
  });
  it('replays only the exact operation, payload and current owner', () => {
    const applied = {
      ...binding,
      lastOperationId: operation,
      lastRequestHash: 'c'.repeat(64),
      generation: 2,
    };
    expect(decide(applied)).toBe('REPLAY');
    expect(() => decide(applied, { requestHash: 'd'.repeat(64) })).toThrow('registration changed');
    expect(() => decide(applied, { ownerId: nextOwner })).toThrow('registration changed');
  });
  it('cannot let a previous owner overwrite or revoke a newer generation', () => {
    const transferred = { ...binding, ownerId: nextOwner, generation: 3 };
    for (const action of ['REGISTER', 'REVOKE'] as const)
      expect(() => decide(transferred, { action })).toThrow('registration changed');
  });
});

describe('device persistence boundary (no live database)', () => {
  const creation = { ...input, expectedVersion: 0 };
  function setup(rows: unknown[][]) {
    const { transactionOnly, queries } = recordDatabase(rows);
    return {
      repository: createNotificationDeviceRepository(transactionOnly, () => now),
      queries,
      text: () => queries.map((query) => query.sql).join('\n'),
      params: () => queries.flatMap((query) => query.params),
    };
  }
  it('serializes absent creation, hashes proof and parameterizes tokens', async () => {
    const test = setup([[], [], [], [], [{ count: 0 }], []]);
    await expect(test.repository.register(owner, installation, creation)).resolves.toEqual({
      installationId: installation,
      version: 1,
      isRegistered: true,
    });
    expect(test.text()).toContain('pg_advisory_xact_lock');
    expect(test.text()).toContain('for update');
    expect(test.text()).not.toContain(input.token);
    expect(test.params()).not.toContain(secret);
    expect(test.params()).toContain(hash);
    expect(test.params()).toContain(input.token);
  });
  it('rejects the sixth active device before persisting', async () => {
    const test = setup([[], [], [], [], [{ count: 5 }]]);
    await expect(test.repository.register(owner, installation, creation)).rejects.toThrow(
      'Five devices',
    );
    expect(test.text()).not.toContain('insert into');
  });
  it('revokes with token removal, new generation and fenced cancellation in one callback', async () => {
    const test = setup([[], [], [], [binding], [], []]);
    await expect(test.repository.revoke(owner, installation, input)).resolves.toEqual({
      installationId: installation,
      version: 2,
      isRegistered: false,
    });
    expect(test.text()).toContain('token = null');
    expect(test.text()).toContain("status in ('PENDING', 'LEASED')");
    expect(test.text()).toContain('claim_id = null');
    expect(test.params()).not.toContain(secret);
  });
  it('does not renew, cancel or advance a replayed operation', async () => {
    // The request hash is computed by the real repository, captured on initial registration.
    const initial = setup([[], [], [], [], [{ count: 0 }], []]);
    await initial.repository.register(owner, installation, creation);
    const insert = initial.queries.find((query) => query.sql.includes('insert into'))!;
    const lastRequestHash = insert.params.find(
      (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) && value !== hash,
    );
    const replay = setup([
      [],
      [],
      [],
      [{ ...binding, lastOperationId: operation, lastRequestHash }],
    ]);
    await expect(replay.repository.register(owner, installation, creation)).resolves.toEqual({
      installationId: installation,
      version: 1,
      isRegistered: true,
    });
    expect(replay.text()).not.toContain('update notification');
  });
  it('renews an unchanged registration at most once a day', async () => {
    const day = 86400000;
    const renewal = async (updatedAt: Date) => {
      const test = setup([[], [], [], [{ ...binding, updatedAt }], [{ count: 0 }], [], []]);
      await test.repository.register(owner, installation, input);
      return test.queries.find((query) => query.sql.includes('update notification_devices'))!
        .params;
    };
    const recent = new Date(now.getTime() - day + 1);
    expect(await renewal(recent)).toEqual(expect.arrayContaining([binding.expiresAt, recent]));
    expect(await renewal(new Date(now.getTime() - day))).toEqual(
      expect.arrayContaining([new Date(now.getTime() + 30 * day), now]),
    );
  });
});
