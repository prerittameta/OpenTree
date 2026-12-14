/**
 * The practice mode of the dev server: the real migrations and the made-up test
 * tree in a database inside the dev server, so the app can be tried with sign-in
 * and the access rules but without a hosted project, an email or a secret.
 *
 * It runs only under `npm run dev`, behind /__practice, and is not part of the
 * built app. It takes the browser's word for who is signed in, which is fine for
 * made-up people on your own machine and for nothing else.
 */
import { openDb, type Db } from '../db/harness';
import { Refusal, type Account, type Store } from '../lib/backend';
import { applyPracticeShapes } from './practiceShapes';
import { asAccount } from './sqlStore';

export interface PracticeRequest {
  op: 'account' | 'rows' | 'call' | 'change';
  /** For `account`: the address the link was "sent" to. */
  email?: string;
  /** For the rest: the account asking. */
  as?: string;
  args?: unknown[];
}

export type PracticeReply = { ok: true; data: unknown } | { ok: false; code: string; message: string };

/**
 * In the practice database everyone in the test tree has an account, so nobody can be
 * invited. VITE_PRACTICE_UNCLAIM=advik,anvi, set when the dev server starts, takes the
 * accounts away from those people, so that Invite can be tried on them.
 */
async function openPractice(): Promise<Db> {
  const db = await openDb();
  for (const name of String(import.meta.env.VITE_PRACTICE_UNCLAIM ?? '').split(',').map((n) => n.trim()).filter(Boolean)) {
    await db.admin('delete from person_claims where person_id = $1', [db.person(name)]);
  }
  await applyPracticeShapes(db).catch((error) => {
    console.error('Practice shapes were not all added.', error);
  });
  return db;
}

let opening: Promise<Db> | undefined;
const strangers = new Map<string, string>();

/** arjun@example.com signs in as Arjun of the test tree, and so on. Any other address is an account that has claimed nobody. */
async function accountFor(db: Db, email: string): Promise<Account> {
  const name = email.split('@')[0].toLowerCase();
  if (db.data.people.some((p) => p.id === name)) return { id: db.user(name), email };
  let id = strangers.get(email);
  if (!id) {
    id = crypto.randomUUID();
    strangers.set(email, id);
    await db.admin('insert into auth.users (id) values ($1)', [id]);
  }
  return { id, email };
}

export async function handle(request: PracticeRequest): Promise<PracticeReply> {
  const db = await (opening ??= openPractice());
  try {
    if (request.op === 'account') return { ok: true, data: await accountFor(db, String(request.email)) };
    if (!['rows', 'call', 'change'].includes(request.op)) throw new Error(`Unknown request: ${request.op}`);
    const data = await db.pg.transaction((tx) =>
      asAccount(tx, String(request.as), (store) => (store[request.op as keyof Store] as (...args: unknown[]) => Promise<unknown>)(...(request.args ?? []))),
    );
    return { ok: true, data };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, code: error.code, message: error.message };
    throw error;
  }
}
