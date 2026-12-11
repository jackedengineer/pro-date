import type { SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { types } from 'pg';
import { vi } from 'vitest';

import type { Database, Transaction } from '../src/client.js';
import * as schema from '../src/schema.js';

/** Builds queries for `toSQL()` without a connection. */
export const mockDatabase = drizzle.mock({ schema });

const dialect = new PgDialect();
export const compile = (query: SQL) => dialect.sqlToQuery(query);

/** A raw result as Drizzle hands it over: timestamps are still text, named by their column type. */
function rawResult(rows: unknown[]) {
  const timestamps = new Set<string>();
  const text = rows.map((row) =>
    Object.fromEntries(
      Object.entries(row as object).map(([name, value]: [string, unknown]) => {
        if (!(value instanceof Date)) return [name, value];
        timestamps.add(name);
        return [name, value.toISOString().replace('T', ' ').replace('Z', '+00')];
      }),
    ),
  );
  const fields = [...timestamps].map((name) => ({ name, dataTypeID: types.builtins.TIMESTAMPTZ }));
  return { rows: text, fields };
}

/**
 * Records raw statements instead of running them. Each is answered with the next entry of `rows`,
 * or with what `rows` returns for its text.
 * `transactionOnly` has no `execute`, so work that escapes the transaction fails the test.
 */
export function recordDatabase(
  rows: unknown[][] | ((sql: string) => unknown[]) = [],
  builders: object = {},
) {
  const queries: ReturnType<typeof compile>[] = [];
  const execute = vi.fn((query: SQL) => {
    const compiled = compile(query);
    queries.push(compiled);
    const answer = typeof rows === 'function' ? rows(compiled.sql) : rows.shift();
    return Promise.resolve(rawResult(answer ?? []));
  });
  const tx = { execute, ...builders } as unknown as Transaction;
  const transaction = vi.fn((run: (tx: Transaction) => unknown) => run(tx));
  return {
    queries,
    tx,
    execute,
    transaction,
    database: { execute, transaction } as unknown as Database,
    transactionOnly: { transaction } as unknown as Database,
  };
}
