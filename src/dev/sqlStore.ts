/**
 * The tree read and changed with plain SQL, for the tests and for the practice
 * mode of the dev server. It does what the hosted API does for a signed-in
 * request, against a Postgres that runs inside the process. Nothing here ships
 * to the browser.
 */
import { Refusal, type Row, type Store } from '../lib/backend';

/** Runs one statement as the signed-in account, inside a transaction that is already open. */
export type Run = (sql: string, params?: unknown[]) => Promise<Row[]>;

const NAME = /^[a-z_]+$/;
const name = (id: string) => {
  if (!NAME.test(id)) throw new Error(`Not a table, column or function name: ${id}`);
  return id;
};

export function sqlStore(run: Run): Store {
  // One statement at a time, each behind a savepoint, so that a refusal undoes only itself.
  let last: Promise<unknown> = Promise.resolve();
  const guarded = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(async () => {
      await run('savepoint store_step');
      try {
        const out = await work();
        await run('release savepoint store_step');
        return out;
      } catch (error) {
        await run('rollback to savepoint store_step');
        const { code, message } = error as { code?: string; message?: string };
        throw new Refusal(code ?? '', message ?? String(error));
      }
    });
    last = next.catch(() => undefined);
    return next;
  };

  return {
    rows: (source, order, isFunction) =>
      guarded(() => run(`select * from public.${name(source)}${isFunction ? '()' : ''} order by ${order.map(name).join(', ')}`)),

    call: (fn, args) =>
      guarded(async () => {
        const keys = Object.keys(args);
        // Like the hosted API: a function that returns one value answers with it, and one that
        // returns a table answers with its rows.
        const rows = await run(
          `select * from public.${name(fn)}(${keys.map((k, i) => `${name(k)} => $${i + 1}`).join(', ')})`,
          keys.map((k) => args[k]),
        );
        if (rows.length === 1 && Object.keys(rows[0]).length === 1 && fn in rows[0]) return rows[0][fn] ?? null;
        return rows;
      }),

    change: (table, key, id, values) =>
      guarded(async () => {
        const columns = Object.keys(values);
        const rows = await run(
          `update public.${name(table)} set ${columns.map((c, i) => `${name(c)} = $${i + 2}`).join(', ')} where ${name(key)} = $1 returning ${name(key)}`,
          [id, ...columns.map((c) => values[c])],
        );
        return rows.length > 0;
      }),
  };
}

/** Anything that runs SQL: the in-process database, or a transaction on it. */
export interface Sql {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/**
 * Runs `work` as a signed-in account, the way the hosted API presents one: it
 * switches to the role every signed-in request runs as and says who is asking.
 * Call it inside an open transaction; the role is handed back when `work` ends.
 */
export async function asAccount<T>(pg: Sql, userId: string, work: (store: Store) => Promise<T>): Promise<T> {
  await pg.query('set local role authenticated');
  await pg.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: userId, role: 'authenticated', aud: 'authenticated' })]);
  try {
    return await work(sqlStore(async (sql, params) => (await pg.query<Row>(sql, params)).rows));
  } finally {
    await pg.query('reset role');
    await pg.query(`select set_config('request.jwt.claims', '', true)`);
  }
}
