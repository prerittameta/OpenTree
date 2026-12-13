#!/usr/bin/env node
/**
 * Asks the hosted Supabase project for every table and function in the migrations,
 * holding only the publishable key and no sign-in, and prints each request and reply.
 * Passes when nothing comes back: no rows, and no function that runs.
 *
 *   node scripts/check-hosted.mjs
 *
 * The publishable key is meant to be public; it is the key the browser will carry.
 * SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY override the project below.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const url = process.env.SUPABASE_URL ?? 'https://msvyqbyhxywtepamntus.supabase.co';
const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_YocuG2GcGrsJJUVpJ9LEnA_Xy3fhNP6';

const dir = fileURLToPath(new URL('../supabase/migrations/', import.meta.url));
const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(dir + f, 'utf8')).join('\n');
const tables = [...sql.matchAll(/^create table public\.(\w+)/gm)].map((m) => m[1]);
const functions = [...sql.matchAll(/^create function public\.(\w+)/gm)].map((m) => m[1]);

const someone = '00000000-0000-4000-8000-000000000001';
const sampleArgs = {
  start_family: { family_name: 'Test', given: 'Test' },
  add_relative: { base_id: someone, kind: 'child', given: 'Test' },
  add_step_parent: { child_id: someone, step_parent_id: someone },
  set_union: { target_union: someone, new_kind: 'married' },
  set_visibility: { target_person: someone, target_group: 'contact', new_level: 'linked' },
  set_sibling_order: { parent_id: someone, children: [someone] },
};

let leaks = 0;
let missing = 0;

async function ask(label, path, init = {}) {
  const res = await fetch(url + path, { ...init, headers: { apikey: key, ...(init.headers ?? {}) } });
  const text = (await res.text()).slice(0, 300);
  console.log(`${init.method ?? 'GET'} ${path}${init.body ? `  ${init.body}` : ''}`);
  console.log(`  -> ${res.status}  ${text || '(empty)'}`);
  return { status: res.status, text, label };
}

console.log(`Project: ${url}`);
console.log(`Sent with every request: apikey: ${key}  (no Authorization header, so nobody is signed in)\n`);

console.log(`Tables (${tables.length}): reading`);
for (const table of tables) {
  const { status, text } = await ask(table, `/rest/v1/${table}?select=*&limit=5`, { headers: { Prefer: 'count=exact' } });
  if (status >= 200 && status < 300) {
    leaks++;
    console.log('  !! the table answered; it should refuse outright');
  }
  // PGRST205 means the table is not on the project, so the refusal proves nothing yet.
  if (text.includes('PGRST205')) missing++;
}

console.log(`\nTables (${tables.length}): writing`);
for (const table of tables) {
  const { status } = await ask(table, `/rest/v1/${table}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: '{}' });
  if (status >= 200 && status < 300) leaks++;
}

console.log(`\nFunctions (${functions.length})`);
for (const fn of functions) {
  const { status } = await ask(fn, `/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sampleArgs[fn] ?? {}) });
  if (status >= 200 && status < 300) leaks++;
}

console.log('\nHelper schema (not served at all)');
{
  const { status } = await ask('private', '/rest/v1/rpc/my_tree', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Profile': 'private' }, body: '{}' });
  if (status >= 200 && status < 300) leaks++;
}

console.log('\nGraphQL');
{
  const body = JSON.stringify({ query: '{ __schema { queryType { fields { name } } } }' });
  const { status, text } = await ask('graphql', '/graphql/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (status >= 200 && status < 300 && tables.some((t) => new RegExp(`"${t.replace(/_/g, '')}collection"`, 'i').test(text.replace(/_/g, '')))) leaks++;
}

if (leaks) {
  console.log(`\nFAILED: ${leaks} request(s) were answered.`);
  process.exit(1);
}
if (missing) {
  console.log(`\nNOT YET: ${missing} of ${tables.length} tables are not on the project. Apply the migrations, then run this again.`);
  process.exit(2);
}
console.log(`\nPASSED: all ${tables.length} tables are on the project and every request from a browser that is not signed in was refused.`);
