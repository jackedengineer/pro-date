import { describe, expect, it } from 'vitest';

import { healthResponseSchema } from '../src/health.js';
import { requestId } from './fixtures';

const healthy = { requestId, service: 'api', status: 'ok', timestamp: '2026-10-04T10:30:00.000Z' };

describe('healthResponseSchema', () => {
  it('accepts a healthy liveness response', () => {
    expect(healthResponseSchema.parse(healthy)).toEqual(healthy);
  });

  it('accepts an unavailable readiness response with named checks', () => {
    const response = { ...healthy, checks: { database: 'down' }, status: 'unavailable' };

    expect(healthResponseSchema.parse(response)).toEqual(response);
  });

  it.each([
    { field: 'status', value: 'unknown' },
    { field: 'requestId', value: 'not-a-uuid' },
    { field: 'timestamp', value: '04/10/2026' },
  ])('rejects an invalid $field', ({ field, value }) => {
    expect(healthResponseSchema.safeParse({ ...healthy, [field]: value }).success).toBe(false);
  });

  it('strips fields outside the public contract', () => {
    const response = {
      ...healthy,
      internalError: 'database password rejected',
      status: 'unavailable',
    };

    expect(healthResponseSchema.parse(response)).not.toHaveProperty('internalError');
  });
});
