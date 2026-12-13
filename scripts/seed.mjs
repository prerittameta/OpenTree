#!/usr/bin/env node
/**
 * Loads the sample family, the Sharmas and the Mishras, 58 people, into the
 * hosted project. Running it again puts the sample back as it was and doubles
 * nothing. Other trees in the project are left alone.
 *
 *   SUPABASE_DB_URL=... npm run seed
 *
 * SUPABASE_DB_URL is the "Session pooler" address from the project's Connect
 * dialog, with the database password filled in. It is read from the environment
 * and never printed or stored.
 */
import { loadSource, runAsOwner } from './lib.mjs';

const [{ sampleData }, { seedSql }] = await loadSource('/src/data/sample.ts', '/src/dev/seed.ts');
const data = sampleData();

runAsOwner(seedSql(data), { quiet: true });
console.log(`Loaded the sample family: ${data.people.length} people in ${data.families.length} families.`);
console.log('What the project now holds:');
runAsOwner(
  `select (select count(*) from public.people) as people, (select count(*) from public.families) as families,
          (select count(*) from public.unions) as couples, (select count(*) from public.parent_links) as parent_links,
          (select count(*) from public.sibling_places) as sibling_places, (select count(*) from public.person_claims) as accounts_linked`,
);
console.log('Next: sign in to the app once, then link your account to a sample person with  OPEN_TREE_EMAIL=you@example.com npm run attach');
