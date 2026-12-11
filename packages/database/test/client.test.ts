import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { types, type Client, type QueryConfig } from 'pg';
import { describe, expect, it } from 'vitest';

import { createPostgresPoolConfig, queryRows } from '../src/client.js';
import * as schema from '../src/schema.js';

describe('database client', () => {
  it('uses bounded connection-pool defaults for the long-running API service', () => {
    expect(
      createPostgresPoolConfig('postgresql://user:password@example.test/pro_date?sslmode=require'),
    ).toEqual({
      connectionString: 'postgresql://user:password@example.test/pro_date?sslmode=require',
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      max: 10,
    });
  });

  it('reads timestamps in handwritten statements as dates, as their row types promise', async () => {
    const fields = [
      { name: 'id', dataTypeID: types.builtins.TEXT },
      { name: 'expiresAt', dataTypeID: types.builtins.TIMESTAMPTZ },
      { name: 'revokedAt', dataTypeID: types.builtins.TIMESTAMPTZ },
    ];
    // Drizzle's own type parsers run on this text, exactly as they do on a server's reply.
    const client = {
      query: ({ types: parsers }: QueryConfig) => {
        const parse = parsers!.getTypeParser(types.builtins.TIMESTAMPTZ) as (
          text: string,
        ) => unknown;
        const expiresAt = parse('2026-12-11 10:00:00.123456+00');
        return Promise.resolve({ fields, rows: [{ id: 'device', expiresAt, revokedAt: null }] });
      },
    } as unknown as Client;

    await expect(queryRows(drizzle(client, { schema }), sql`select 1`)).resolves.toEqual([
      { id: 'device', expiresAt: new Date('2026-12-11T10:00:00.123Z'), revokedAt: null },
    ]);
  });
});
