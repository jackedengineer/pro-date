import type { SQL } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, types, type PoolConfig } from 'pg';

import * as schema from './schema.js';

export type ProDateDatabase = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<ProDateDatabase['transaction']>[0]>[0];
/** The connection pool, or a transaction already open on it. */
export type Database = ProDateDatabase | Transaction;

export function createPostgresPoolConfig(connectionString: string): PoolConfig {
  return {
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    max: 10,
  };
}

export function createDatabaseResources(connectionString: string) {
  const pool = new Pool(createPostgresPoolConfig(connectionString));
  return { database: drizzle(pool, { schema }), pool };
}

/**
 * Runs a handwritten statement. `Row` describes what its select or returning list produces.
 * Drizzle leaves timestamps as text here, unlike in its query builder, so they become dates.
 */
export async function queryRows<Row extends Record<string, unknown> = Record<string, unknown>>(
  database: Database,
  query: SQL,
): Promise<Row[]> {
  const { fields, rows } = await database.execute(query);
  for (const { name, dataTypeID } of fields)
    if (dataTypeID === Number(types.builtins.TIMESTAMPTZ))
      for (const row of rows) if (row[name] !== null) row[name] = new Date(row[name] as string);
  return rows as Row[];
}

/** Unwraps the single row a write must return. */
export function requireRow<Row>([row]: Row[], message: string): Row {
  if (row === undefined) throw new Error(message);
  return row;
}
