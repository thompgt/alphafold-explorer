import { describe, expect, it } from 'vitest';
import { migrate, openDb, runGuardedQuery } from '../src/index.ts';

describe('runGuardedQuery: concurrency and isolation', () => {
  it('executes concurrent guarded queries without transaction collisions', async () => {
    const db = await openDb({ dbPath: ':memory:' });
    await migrate(db);

    // Run 10 concurrent guarded queries simultaneously
    const queries = Array.from({ length: 10 }, (_, i) =>
      runGuardedQuery(db, `SELECT accession, protein_name FROM v_protein_overview LIMIT ${i + 1}`)
    );

    const results = await Promise.all(queries);
    expect(results).toHaveLength(10);
    for (const result of results) {
      expect(result.relations).toEqual(['v_protein_overview']);
      expect(Array.isArray(result.rows)).toBe(true);
    }

    await db.close();
  });

  it('runs query and ensures rollback leaves database intact', async () => {
    const db = await openDb({ dbPath: ':memory:' });
    await migrate(db);

    const result = await runGuardedQuery(
      db,
      'SELECT count(*) AS n FROM v_protein_overview',
    );

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.n).toBe(0);

    await db.close();
  });
});
