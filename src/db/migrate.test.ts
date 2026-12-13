/** Applying the invitation migrations to a project that already holds data. */
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';
import { MIGRATIONS, SUPABASE_SHIM } from './harness';

it('turns each hold that already exists into a request to the person it waits for', async () => {
  const pg = new PGlite();
  await pg.exec(SUPABASE_SHIM);
  const first = MIGRATIONS.filter((m) => m.name <= '20261213230000_stored_order_review.sql');
  const rest = MIGRATIONS.filter((m) => m.name > '20261213230000_stored_order_review.sql');
  expect(first).toHaveLength(4);
  for (const m of first) await pg.exec(m.sql);
  const ids = ['0000001a-0000-4000-8000-000000000001', '0000001a-0000-4000-8000-000000000002', '0000001a-0000-4000-8000-000000000003'];
  for (const id of ids) await pg.query('insert into people (id) values ($1)', [id]);
  await pg.query('insert into claim_holds (person_id, waits_for) values ($1, $2), ($3, $4)', [ids[0], [ids[1], ids[2]], ids[1], []]);
  for (const m of rest) await pg.exec(m.sql);
  const rows = await pg.query<{ kind: string; asked_person: string; about_person: string; state: string }>(
    'select kind, asked_person, about_person, state from requests order by asked_person',
  );
  expect(rows.rows).toEqual([
    { kind: 'hold', asked_person: ids[1], about_person: ids[0], state: 'open' },
    { kind: 'hold', asked_person: ids[2], about_person: ids[0], state: 'open' },
  ]);
  expect((await pg.query('select count(*)::int as n from claim_holds where added_by is null')).rows).toEqual([{ n: 2 }]);
});
