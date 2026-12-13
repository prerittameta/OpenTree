#!/usr/bin/env node
/**
 * Links the account that signed in with an email to one person of the sample
 * family, so that signing in shows the tree as that person. By default the
 * person is Arjun Sharma, the "you" of the prototype.
 *
 *   SUPABASE_DB_URL=... OPEN_TREE_EMAIL=you@example.com npm run attach
 *   SUPABASE_DB_URL=... OPEN_TREE_EMAIL=you@example.com OPEN_TREE_PERSON=meena npm run attach
 *
 * Sign in to the app with that email once first, so that the account exists.
 * Run `npm run seed` before this. Whatever the account or the person was linked
 * to before is unlinked. Only the project owner can do this: no browser can.
 */
import { loadSource, need, runAsOwner } from './lib.mjs';

const email = need('OPEN_TREE_EMAIL', 'the email address the account signed in with');
const personId = process.env.OPEN_TREE_PERSON ?? 'arjun';

const [{ sampleData }, { attachSql, seedIds }] = await loadSource('/src/data/sample.ts', '/src/dev/seed.ts');
const data = sampleData();
let sql;
try {
  sql = attachSql(data, email, personId);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}

runAsOwner(sql, { quiet: true });
const person = data.people.find((p) => p.id === personId);
console.log(`${email} is now ${person.given} ${person.surname} in the sample family. Reload the app, or choose "Look again".`);
runAsOwner(
  `select i.given, i.surname, c.claimed_at from public.person_claims c join public.person_identity i on i.person_id = c.person_id
    where c.person_id = '${seedIds(data).person.get(personId)}'`,
);
