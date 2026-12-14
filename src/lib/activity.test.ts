/**
 * "Last change" and the changes thread, as the app asks for them: through the same store the
 * screens use, against the database in the test, with the names only the tree the server sent can give.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openDb, type Db } from '../db/harness';
import { call } from '../db/helpers';
import { asAccount } from '../dev/sqlStore';
import { FILTERS, activityWords, filterOf, groupLabel, lastChange, lastChangeLine, loadActivity } from './activity';
import { t } from './i18n';
import { namesIn } from './family';
import { buildGraph } from './graph';
import { loadTree, savePerson } from './remote';

// Several of these read as every person in the test tree, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

let db: Db;
beforeAll(async () => {
  db = await openDb();
}, 120_000);

const as = <T>(who: string, work: Parameters<typeof asAccount<T>>[2]) => asAccount(db.pg, db.user(who), work);

async function homeOf(who: string) {
  return as(who, async (store) => {
    const data = (await loadTree(store))!;
    const changes = await loadActivity(store);
    return { data, changes, who: namesIn(data, buildGraph(data)) };
  });
}

describe('the home screen reads what the server allows', () => {
  it('says nothing is recorded in a tree that has never been edited by a signed-in profile', async () => {
    await db.sandbox(async () => {
      const home = await homeOf('arjun');
      expect(home.changes).toEqual([]);
      expect(lastChange(home.changes)).toBeNull();
      expect(lastChangeLine(null, home.data, home.who)).toEqual({ heading: 'Last change', text: 'No changes recorded yet' });
      expect(lastChangeLine(null, home.data, home.who, 'hi')).toEqual({ heading: 'अंतिम बदलाव', text: 'अभी कोई बदलाव दर्ज नहीं' });
    });
  });

  it('shows the last change and who made it after a profile is saved, without any of what it held', async () => {
    await db.sandbox(async () => {
      const mahesh = (await homeOf('mahesh')).data.people.find((p) => p.id === db.person('mahesh'))!;
      const problems = await as('mahesh', (store) => savePerson(store, mahesh, { ...mahesh, phone: '+91 98765 43210', city: 'Meerut' }));
      expect(problems).toEqual([]);

      // His wife may read both groups; Aditi only the one that is for the family.
      const kamla = await homeOf('kamla');
      expect(kamla.changes.map((c) => [c.kind, c.group, c.actorId]).sort()).toEqual([
        ['details_changed', 'about', db.person('mahesh')],
        ['details_changed', 'contact', db.person('mahesh')],
      ]);
      const aditi = await homeOf('aditi');
      expect(aditi.changes.map((c) => c.group)).toEqual(['about']);

      const line = lastChangeLine(lastChange(aditi.changes), aditi.data, aditi.who);
      expect(line).toEqual({ heading: 'Last change, by Mahesh Sharma', text: 'Mahesh Sharma changed their about.' });
      for (const home of [kamla, aditi]) {
        const everything = JSON.stringify([home.changes, ...home.changes.map((c) => activityWords(c, home.data, home.who))]);
        expect(everything).not.toMatch(/98765|Meerut/);
      }
      expect(activityWords(kamla.changes.find((c) => c.group === 'contact')!, kamla.data, kamla.who).text).toBe('Mahesh Sharma changed their contact and social.');
    });
  });

  it('words each kind of change, and files it under a filter that exists', async () => {
    await db.sandbox(async () => {
      await as('mahesh', (store) => store.call('make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') }));
      await as('arjun', (store) => store.call('step_down', { family_id: db.family('sharma') }));
      await as('megha', (store) => store.call('add_relative', { base_id: db.person('megha'), kind: 'parent', given: 'Mum' }));
      await as('aditi', (store) => store.call('remove_person', { person_id: db.person('aditi') }));
      await as('aditi', (store) => store.call('restore_person', { person_id: db.person('aditi') }));
      const home = await homeOf('rohit');
      const texts = home.changes.map((c) => activityWords(c, home.data, home.who).text).sort();
      expect(texts).toEqual([
        'Aditi Sharma was brought back to the Sharma family.',
        'Aditi Sharma was made an admin of the Sharma family.',
        'Aditi Sharma was removed from the Sharma family.',
        'Arjun Sharma stepped down as an admin of the Sharma family.',
        'Mum was added to the Sharma family.',
      ]);
      const ids = FILTERS.map((f) => f.id);
      for (const c of home.changes) expect(ids).toContain(filterOf(c.kind));
      for (const f of FILTERS) {
        expect(t('hi', f.key).trim()).not.toBe('');
        expect(t('en', f.key).trim()).not.toBe('');
        expect(t('hi', f.key)).not.toContain(' / ');
      }
      expect(groupLabel('contact')).toBe('Contact and social');
      expect(groupLabel('contact', 'hi')).toBe('संपर्क');
    });
  });

  it('pages back through the changes by their time', async () => {
    await db.sandbox(async () => {
      for (const group of ['about', 'heritage', 'birthday', 'personal', 'contact'] as const) {
        await db.act(db.user('mahesh'), async (q) => {
          const edit = {
            about: `update person_about set city = coalesce(city, '') || '!' where person_id = $1`,
            heritage: `update person_heritage set gotra = coalesce(gotra, '') || '!' where person_id = $1`,
            birthday: `update person_birthday set birth_place = coalesce(birth_place, '') || '!' where person_id = $1`,
            personal: `update person_personal set blood_group = case when blood_group = 'O+' then 'A+' else 'O+' end where person_id = $1`,
            contact: `update person_contact set phone = coalesce(phone, '') || '!' where person_id = $1`,
          }[group];
          await q(edit, [db.person('mahesh')]);
        });
      }
      const all = await as('mahesh', (store) => loadActivity(store, 100));
      expect(all).toHaveLength(5);
      const first = await as('mahesh', (store) => loadActivity(store, 2));
      const rest = await as('mahesh', (store) => loadActivity(store, 100, first[first.length - 1].at));
      expect([...first, ...rest].map((c) => c.group).sort()).toEqual(all.map((c) => c.group).sort());
      expect(rest.every((c) => c.at < first[first.length - 1].at)).toBe(true);
      // A person's own changes are theirs to read, and nobody outside the family hears of them.
      expect(await as('prakash', (store) => loadActivity(store))).toEqual([]);
    });
  });

  it('refuses an account that is no profile with nothing at all', async () => {
    await db.sandbox(async () => {
      await db.act(db.user('mahesh'), (q) => call(q, 'make_admin', { family_id: db.family('sharma'), person_id: db.person('aditi') }));
      expect(await asAccount(db.pg, '00000000-0000-4000-8000-0000000000aa', (store) => loadActivity(store))).toEqual([]);
    });
  });
});
