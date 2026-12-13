/** Small helpers shared by the tests that call the functions a browser may call. */
import type { Db, Query, Row } from './harness';

export const DENIED = '42501';
export const BAD_REQUEST = '22023';
export const NOBODY = '99999999-9999-4999-8999-999999999999';

export const callSql = (fn: string, args: Record<string, unknown> = {}) =>
  `select * from public.${fn}(${Object.keys(args).map((name, i) => `${name} => $${i + 1}`).join(', ')})`;

/** Calls one of the functions with named arguments, as the Supabase client sends them. */
export const call = (q: Query, fn: string, args: Record<string, unknown> = {}) => q(callSql(fn, args), Object.values(args));

/** The first value a call returns, for a function that returns one value. */
export async function value<T = string>(q: Query, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  return Object.values((await call(q, fn, args))[0])[0] as T;
}

/** Calls a function that must be refused, and says how. */
export const makeRefused = (db: Db) => (q: Query, fn: string, args: Record<string, unknown> = {}) => db.refused(q, callSql(fn, args), Object.values(args));

/** Takes the accounts away from these people, so they are profiles nobody has claimed. */
export async function unclaim(db: Db, people: string[]) {
  for (const p of people) await db.admin('delete from person_claims where person_id = $1', [db.person(p)]);
}

/** A signed-in account that has claimed nobody, other than the one the harness makes. */
export async function newUser(db: Db, n: number) {
  const id = `7e000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
  await db.admin('insert into auth.users (id) values ($1)', [id]);
  return id;
}

export const rowsOf = async (q: Query, sql: string, params: unknown[] = []): Promise<Row[]> => q(sql, params);
