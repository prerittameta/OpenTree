#!/usr/bin/env node
/**
 * Shows, against the hosted project, that two signed-in accounts get different
 * things for the same person, as the access rules say. Run `npm run seed` first.
 *
 *   SUPABASE_DB_URL=... SUPABASE_SECRET_KEY=... npm run two-accounts
 *
 * What it does:
 *   1. Makes two throwaway accounts with the secret key. No email is sent.
 *   2. Links one to Aditi Sharma and one to Karan Shukla of the sample family. If
 *      either is already linked to an account, it stops and changes nothing.
 *   3. Signs in as each, in memory only, and asks the API the same questions as each.
 *      Every request and reply is printed. No key, password or session is.
 *   4. Reads the whole tree as each account with the app's own loader, tries two
 *      changes the rules refuse, and checks nothing changed.
 *   5. Removes the two accounts again, and with them their links, also when it is
 *      interrupted. If a refused change had gone through, it is undone and reported.
 *
 * SUPABASE_SECRET_KEY is the project's secret key (Settings, API keys). It and
 * SUPABASE_DB_URL are read from the environment and never printed or stored.
 */
import { createClient } from '@supabase/supabase-js';
import { loadSource, need, projectUrl, publishableKey, runAsOwner } from './lib.mjs';

const secretKey = need('SUPABASE_SECRET_KEY', "the project's secret key, from Settings, API keys");
need('SUPABASE_DB_URL', 'the database connection address, with its password');

const [{ sampleData }, { attachSql, seedIds, restoreWorkSql, removePersonSql }, { loadTree, savePerson, addRelative, explain, CANNOT_ADD }, { supabaseStore }] = await loadSource(
  '/src/data/sample.ts',
  '/src/dev/seed.ts',
  '/src/lib/remote.ts',
  '/src/lib/supabase.ts',
);
const sample = sampleData();
const ids = seedIds(sample).person;
const nameOf = new Map([...ids].map(([name, id]) => [id, name]));
const quiet = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

const admin = createClient(projectUrl, secretKey, quiet);
const stamp = Date.now().toString(36);
const accounts = [
  { label: 'A', person: 'aditi', email: `open-tree-check-a-${stamp}@example.com` },
  { label: 'B', person: 'karan', email: `open-tree-check-b-${stamp}@example.com` },
];

let failed = false;
let stopped = false;
const check = (ok, text) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${text}`);
  if (!ok) failed = true;
};

/** Prints each request to the data API and its reply, without any header. */
function tracing(label, on) {
  return async (input, init) => {
    const response = await fetch(input, init);
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (on.value && url.pathname.startsWith('/rest/')) {
      const body = await response.clone().text();
      console.log(`  [account ${label}] ${init?.method ?? 'GET'} ${url.pathname}${decodeURIComponent(url.search)}${init?.body ? `  ${String(init.body)}` : ''}`);
      console.log(`      -> ${response.status}  ${body.length > 600 ? `${body.slice(0, 600)}…` : body || '(empty)'}`);
    }
    return response;
  };
}

/** Removes the throwaway accounts, and with them their links. Safe to call twice. */
let removed = false;
async function removeAccounts() {
  if (removed) return;
  removed = true;
  console.log('\n7. Removing the two throwaway accounts');
  for (const account of accounts) {
    if (!account.userId) continue;
    const { error } = await admin.auth.admin.deleteUser(account.userId);
    console.log(`  account ${account.label}: ${error ? `could not be removed (${error.message}); remove ${account.email} under Authentication, Users` : 'removed, and its link with it'}`);
  }
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    console.error(`\nInterrupted (${signal}).`);
    void removeAccounts().finally(() => process.exit(130));
  });
}

/** Undoes, as the owner, a change the rules should have refused. */
const undo = [];

try {
  console.log(`Project: ${projectUrl}\n`);
  console.log('1. Two throwaway accounts, removed again at the end:');
  for (const account of accounts) console.log(`  account ${account.label}: ${account.email}`);
  for (const account of accounts) {
    const { data, error } = await admin.auth.admin.createUser({ email: account.email, email_confirm: true });
    if (error) throw new Error(`Could not make an account: ${error.message}`);
    account.userId = data.user.id;
  }

  console.log('\n2. Linking them to two sample people, as the database owner');
  // One statement for each account: the tool sends each on its own.
  runAsOwner(accounts.map((a) => attachSql(sample, a.email, a.person, false)), { quiet: true });
  for (const a of accounts) {
    const p = sample.people.find((x) => x.id === a.person);
    console.log(`  account ${a.label} is ${p.given} ${p.surname}`);
  }
  console.log('  Aditi is in both families. Karan is a Sharma only, so the Mishras are a linked family to him.');

  console.log('\n3. Signing in as each, in memory. The session is never printed or stored.');
  for (const account of accounts) {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.email });
    if (error) throw new Error(`Could not make a sign-in link: ${error.message}`);
    account.trace = { value: false };
    account.client = createClient(projectUrl, publishableKey, { ...quiet, global: { fetch: tracing(account.label, account.trace) } });
    // The link's one-time token is exchanged for a session here, in memory. Older projects name the kind differently.
    let signedIn = await account.client.auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'email' });
    if (signedIn.error) {
      const again = await admin.auth.admin.generateLink({ type: 'magiclink', email: account.email });
      if (again.error) throw new Error(`Could not make a sign-in link: ${again.error.message}`);
      signedIn = await account.client.auth.verifyOtp({ token_hash: again.data.properties.hashed_token, type: 'magiclink' });
    }
    if (signedIn.error) throw new Error(`Could not sign in: ${signedIn.error.message}`);
    console.log(`  account ${account.label} signed in: ${signedIn.data.session ? 'yes' : 'no'}`);
  }
  const [a, b] = accounts;

  const ask = async (title, table, person) => {
    console.log(`\n  ${title}`);
    const out = [];
    for (const account of accounts) {
      account.trace.value = true;
      const { data, error } = await account.client.from(table).select('*').eq('person_id', ids.get(person));
      account.trace.value = false;
      if (error) throw new Error(error.message);
      out.push(data);
    }
    return out;
  };

  console.log('\n4. The same questions, asked by each account. Sent with each: the publishable key and that account’s own session.');

  let [forA, forB] = await ask('Suresh Sharma’s phone and email. He is Aditi’s father and Karan’s uncle; contact details are for close family.', 'person_contact', 'suresh');
  check(forA.length === 1 && !!forA[0].phone, 'Aditi, his daughter, gets the contact details');
  check(forB.length === 0, 'Karan, his nephew, gets no row at all');

  [forA, forB] = await ask('Suresh Sharma’s year of birth and blood group, also for close family.', 'person_personal', 'suresh');
  check(forA.length === 1 && forA[0].birth_year === 1965, 'Aditi gets the year of birth');
  check(forB.length === 0, 'Karan gets no row');

  [forA, forB] = await ask('Suresh Sharma’s work and city, shared with his family.', 'person_about', 'suresh');
  check(forA.length === 1 && forB.length === 1 && forB[0].city === 'Jaipur', 'both get it: both are Sharmas');

  [forA, forB] = await ask('The name of Diya Mishra, a child. A child’s name stays inside the family.', 'person_identity', 'diya');
  check(forA.length === 1 && forA[0].given === 'Diya', 'Aditi, who is also a Mishra, gets her name');
  check(forB.length === 0, 'Karan, from the linked family, gets no name: a locked card');

  console.log('\n  Diya’s card itself: both may know that she is there, and her gender.');
  for (const account of accounts) {
    account.trace.value = true;
    const { data } = await account.client.from('people').select('*').eq('id', ids.get('diya'));
    account.trace.value = false;
    check(data?.length === 1, `account ${account.label} gets the card`);
  }

  console.log('\n  Nobody signed in: the same question with the publishable key alone.');
  const nobody = { value: true };
  const stranger = createClient(projectUrl, publishableKey, { ...quiet, global: { fetch: tracing('none', nobody) } });
  const anonymous = await stranger.from('person_identity').select('*').eq('person_id', ids.get('suresh'));
  check((anonymous.data ?? []).length === 0, 'nothing comes back');

  console.log('\n5. The whole tree, read by the app’s own loader as each account');
  const trees = {};
  for (const account of accounts) {
    const tree = await loadTree(supabaseStore(account.client));
    trees[account.label] = tree;
    const locked = tree.people.filter((p) => !p.seen.includes('identity')).map((p) => nameOf.get(p.id) ?? p.id);
    const count = (group) => tree.people.filter((p) => p.seen.includes(group)).length;
    console.log(`  account ${account.label} (${nameOf.get(tree.meId)}): ${tree.people.length} people, ${count('identity')} with a name, ${count('contact')} with contact details, ${count('personal')} with a year of birth`);
    console.log(`      locked cards: ${locked.length ? locked.sort().join(', ') : 'none'}`);
  }
  check(trees.A.people.length === 58 && trees.A.people.every((p) => p.seen.includes('identity')), 'Aditi sees all 58 people by name');
  const lockedForB = trees.B.people.filter((p) => !p.seen.includes('identity')).map((p) => nameOf.get(p.id)).sort();
  check(JSON.stringify(lockedForB) === JSON.stringify(['diya', 'reyansh', 'saanvi', 'shreya']), 'Karan sees 58 cards, four of them locked: the three Mishra children, and Shreya, who keeps her name to her family');

  console.log('\n6. Two changes the rules refuse, tried as Karan');
  const sureshForB = trees.B.people.find((p) => p.id === ids.get('suresh'));
  b.trace.value = true;
  const refusedSave = await savePerson(supabaseStore(b.client), sureshForB, { ...sureshForB, occupation: 'Changed by Karan' });
  b.trace.value = false;
  console.log(`  The app would say: ${JSON.stringify(refusedSave)}`);
  check(refusedSave.length === 1 && refusedSave[0] === 'About: you are not allowed to change this.', 'changing his uncle’s work is refused');
  if (!refusedSave.length) undo.push(restoreWorkSql(sample, 'suresh'));

  b.trace.value = true;
  const refusedAdd = await addRelative(supabaseStore(b.client), 'child', ids.get('suresh'), { given: 'Made up', surname: 'Sharma', gender: 'm' }).then(
    (id) => ({ added: id }),
    (error) => error,
  );
  b.trace.value = false;
  if (refusedAdd.added) undo.push(removePersonSql(String(refusedAdd.added)));
  console.log(`  The app would say: ${JSON.stringify(refusedAdd.added ? 'added' : explain(refusedAdd, CANNOT_ADD))}`);
  check(refusedAdd.code === '42501', 'adding a child to his uncle is refused');

  const { data: after } = await admin.from('person_about').select('occupation').eq('person_id', ids.get('suresh'));
  const { count: people } = await admin.from('people').select('*', { count: 'exact', head: true });
  if (after) check(after[0]?.occupation === 'Civil engineer', 'Suresh’s work is unchanged, read with the secret key');
  if (people !== null) console.log(`  People in the project: ${people}`);
} catch (error) {
  failed = true;
  stopped = true;
  console.log(`\nStopped before the checks were done: ${error.message}`);
} finally {
  if (undo.length) {
    console.log('\nA change that should have been refused went through. Undoing it as the owner.');
    try {
      runAsOwner(undo, { quiet: true });
      console.log('  undone');
    } catch (error) {
      console.error(`  could not be undone: ${error.message}\n  Run by hand: ${undo.join('; ')}`);
    }
  }
  await removeAccounts();
}

console.log(!failed ? '\nPASSED. The two accounts got what the rules say, and nothing more.' : stopped ? '\nNOT PASSED. It stopped before the checks were done; see "Stopped" above.' : '\nNOT PASSED. See the lines marked FAIL above.');
process.exit(failed ? 1 : 0);
