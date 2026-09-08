import type { Db } from './db.ts';
import { normaliseRow } from './db.ts';
import { guardSql, type GuardOptions, type GuardedSql } from './sqlGuard.ts';

export interface GuardedQueryResult extends GuardedSql {
  rows: Record<string, unknown>[];
}

/**
 * Runs model-generated SQL as safely as this process can.
 *
 * Two independent layers, because either one alone is a single point of failure:
 *   1. guardSql only lets a read-only SELECT over allowed views through at all;
 *   2. the statement runs inside an isolated connection and transaction that is
 *      always rolled back, so anything that did slip past the guard still cannot commit,
 *      and concurrent queries never collide on transaction state.
 */
export async function runGuardedQuery(
  db: Db,
  sql: string,
  options: GuardOptions = {},
): Promise<GuardedQueryResult> {
  const guarded = guardSql(sql, options);

  if (typeof db.createConnection === 'function') {
    const conn = await db.createConnection();
    try {
      await conn.run('BEGIN TRANSACTION');
      try {
        const reader = await conn.runAndReadAll(guarded.sql);
        const rows = reader.getRowObjects().map(normaliseRow);
        return { ...guarded, rows };
      } finally {
        await conn.run('ROLLBACK');
      }
    } finally {
      conn.closeSync();
    }
  }

  await db.exec('BEGIN TRANSACTION');
  try {
    const rows = await db.all(guarded.sql);
    return { ...guarded, rows };
  } finally {
    await db.exec('ROLLBACK');
  }
}

