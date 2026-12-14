/**
 * The sample family as SQL for the project owner to run against a hosted
 * project, and the SQL that links a signed-in account to one sample person.
 * Both need the owner's own connection: no browser can do either.
 * scripts/seed.mjs and scripts/attach.mjs run them. Nothing here ships to the browser.
 *
 * Every function here returns ONE statement. The Supabase tool sends what it is
 * given as a single prepared statement, and the database refuses two commands in
 * one. The tests send each the same way.
 */
import { dateValue } from '../lib/graph';
import type { FieldGroup, Person, TreeData } from '../types';

const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];

function fixedId(kind: number, n: number): string {
  return `5eed${kind.toString(16).padStart(4, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

/**
 * The database ids the sample family is loaded under. They are always the same,
 * so loading it twice changes nothing, and so a sample person can be named later.
 */
export function seedIds(data: TreeData) {
  return {
    person: new Map(data.people.map((p, i) => [p.id, fixedId(1, i + 1)])),
    family: new Map(data.families.map((f, i) => [f.id, fixedId(2, i + 1)])),
    union: new Map(data.unions.map((u, i) => [u.id, fixedId(3, i + 1)])),
  };
}

/** A value written into SQL text. */
function lit(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === '') return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return `'${value.replace(/'/g, "''")}'`;
}

function birthParts(p: Person) {
  const [y, m, d] = (p.birthDate ?? '').split('-');
  return { year: y ? +y : null, month: m ? +m : null, day: d ? +d : null };
}

/** One statement that loads `data` as the project owner. Running it again puts the sample back as it was. */
export function seedSql(data: TreeData): string {
  const ids = seedIds(data);
  const person = (id: string) => lit(ids.person.get(id)!);
  const family = (id: string) => lit(ids.family.get(id)!);
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const lines: string[] = [];
  const run = (sql: string) => lines.push(`  ${sql};`);

  for (const f of data.families) {
    run(
      `insert into public.families (id, name, native_name, color) values (${family(f.id)}, ${lit(f.name)}, ${lit(f.nativeName)}, ${lit(f.color)}) ` +
        `on conflict (id) do update set name = excluded.name, native_name = excluded.native_name, color = excluded.color`,
    );
  }

  for (const p of data.people) {
    const id = person(p.id);
    const born = birthParts(p);
    const passed = !!p.deceased || !!p.deathDate;
    run(`insert into public.people (id, gender) values (${id}, ${lit(p.gender)}) on conflict (id) do update set gender = excluded.gender`);
    run(
      `update public.person_identity set given = ${lit(p.given) === 'null' ? "''" : lit(p.given)}, surname = ${lit(p.surname) === 'null' ? "''" : lit(p.surname)}, ` +
        `maiden_name = ${lit(p.maidenName)}, native_name = ${lit(p.nativeName)}, nickname = ${lit(p.nickname)}, photo = ${lit(p.photo)}, ` +
        `deceased = ${passed}, death_date = ${lit(p.deathDate)} where person_id = ${id}`,
    );
    run(`update public.person_about set occupation = ${lit(p.occupation)}, city = ${lit(p.city)}, bio = ${lit(p.bio)} where person_id = ${id}`);
    run(
      `update public.person_heritage set gotra = ${lit(p.gotra)}, kuldevta = ${lit(p.kuldevta)}, native_village = ${lit(p.nativeVillage)}, ` +
        `rashi = ${lit(p.rashi)}, nakshatra = ${lit(p.nakshatra)} where person_id = ${id}`,
    );
    run(`update public.person_birthday set birth_month = ${lit(born.month)}, birth_day = ${lit(born.day)}, birth_time = ${lit(p.birthTime)}, birth_place = ${lit(p.birthPlace)} where person_id = ${id}`);
    run(`update public.person_personal set birth_year = ${lit(born.year)}, blood_group = ${lit(p.bloodGroup)} where person_id = ${id}`);
    run(
      `update public.person_contact set phone = ${lit(p.phone)}, email = ${lit(p.email)}, whatsapp = ${lit(p.whatsapp)}, ` +
        `instagram = ${lit(p.instagram)}, facebook = ${lit(p.facebook)}, linkedin = ${lit(p.linkedin)} where person_id = ${id}`,
    );
    for (const f of p.families) run(`insert into public.family_members (family_id, person_id) values (${family(f)}, ${id}) on conflict do nothing`);

    // The levels a sample person chose. The table keeps name and photo no narrower than the family.
    run(`delete from public.person_visibility where person_id = ${id}`);
    for (const group of GROUPS) {
      const level = p.visibility?.[group];
      if (!level) continue;
      const stored = group === 'identity' && (level === 'me' || level === 'close') ? 'family' : level;
      run(`insert into public.person_visibility (person_id, field_group, level) values (${id}, ${lit(group)}, ${lit(stored)})`);
    }
  }

  for (const p of data.people) {
    for (const parent of p.parents) run(`insert into public.parent_links (child_id, parent_id) values (${person(p.id)}, ${person(parent)}) on conflict do nothing`);
  }

  // The order of each parent's children, eldest first, from the dates of birth. A child with no year gets no place.
  for (const parent of data.people) {
    data.people
      .filter((c) => c.parents.includes(parent.id) && dateValue(c.birthDate) !== null)
      .sort((x, y) => dateValue(x.birthDate)! - dateValue(y.birthDate)! || (ids.person.get(x.id)! < ids.person.get(y.id)! ? -1 : 1))
      .forEach((child, i) =>
        run(
          `insert into public.sibling_places (child_id, parent_id, place) values (${person(child.id)}, ${person(parent.id)}, ${i + 1}) ` +
            `on conflict (child_id, parent_id) do update set place = excluded.place`,
        ),
      );
  }

  // Where each couple comes among each partner's couples: earliest wedding first.
  const orderOf = (unionId: string, personId: string) =>
    data.unions
      .filter((u) => u.a === personId || u.b === personId)
      .sort((x, y) => (dateValue(x.marriedOn) ?? Infinity) - (dateValue(y.marriedOn) ?? Infinity))
      .findIndex((u) => u.id === unionId) + 1;

  for (const u of data.unions) {
    const [a, b] = ids.person.get(u.a)! < ids.person.get(u.b)! ? [u.a, u.b] : [u.b, u.a];
    // A marriage in the sample ended only when a husband or wife passed away.
    const passing = [byId.get(a)?.deathDate, byId.get(b)?.deathDate].filter((d): d is string => !!d).sort()[0];
    run(`insert into public.unions (id, partner_a, partner_b) values (${lit(ids.union.get(u.id)!)}, ${person(a)}, ${person(b)}) on conflict (partner_a, partner_b) do nothing`);
    run(
      `update public.union_details set kind = 'married', married_on = ${lit(u.marriedOn)}, ended_by = ${passing ? "'death'" : 'null'}, ended_on = ${lit(passing)}, ` +
        `partner_a_order = ${orderOf(u.id, a)}, partner_b_order = ${orderOf(u.id, b)} ` +
        `where union_id = (select id from public.unions where partner_a = ${person(a)} and partner_b = ${person(b)})`,
    );
  }

  for (const f of data.families) {
    for (const admin of f.admins) run(`insert into public.family_admins (family_id, person_id) values (${family(f.id)}, ${person(admin)}) on conflict do nothing`);
  }
  for (const [x, y] of data.links) {
    const [a, b] = ids.family.get(x)! < ids.family.get(y)! ? [x, y] : [y, x];
    run(`insert into public.family_links (family_a, family_b) values (${family(a)}, ${family(b)}) on conflict do nothing`);
  }

  return `do $seed$\nbegin\n${lines.join('\n')}\nend\n$seed$;\n`;
}

/** A plain address only: it is written into SQL. */
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * One statement that makes the account that signed in with `email` the sample
 * person `personId`, such as 'arjun'. The account must have signed in once: that
 * is what shows the address is theirs. Whatever either was linked to before is
 * unlinked, unless `replace` is false, in which case a link already there stops it.
 */
export function attachSql(data: TreeData, email: string, personId: string, replace = true): string {
  if (!EMAIL.test(email)) throw new Error(`"${email}" does not look like an email address.`);
  const target = seedIds(data).person.get(personId);
  if (!target) throw new Error(`Nobody called "${personId}" in the sample family. Use an id from src/data/sample.ts, such as arjun or meena.`);
  return `do $attach$
declare
  v_user uuid;
  v_found integer;
begin
  -- An account counts only once its address is confirmed, by opening a link sent to it.
  select count(*), min(u.id::text)::uuid into v_found, v_user
    from auth.users u where lower(u.email) = lower(${lit(email)}) and u.email_confirmed_at is not null;
  if v_found = 0 then
    raise exception 'Nobody has signed in with % yet. Sign in to the app with that email once, then run this again.', ${lit(email)};
  end if;
  if v_found > 1 then
    raise exception 'More than one account has the address %. Nothing was linked.', ${lit(email)};
  end if;
  if not exists (select 1 from public.people p where p.id = ${lit(target)}) then
    raise exception 'The sample family is not loaded. Run the seed first.';
  end if;
  if ${replace ? 'false' : 'true'} and exists (select 1 from public.person_claims c where c.user_id = v_user or c.person_id = ${lit(target)}) then
    raise exception 'The sample person % is already linked to an account. Nothing was changed.', ${lit(personId)};
  end if;
  delete from public.person_claims c where c.user_id = v_user or c.person_id = ${lit(target)};
  insert into public.person_claims (person_id, user_id) values (${lit(target)}, v_user);
end
$attach$;
`;
}

/** One statement that counts what the project holds, for the seed to print. */
export function countsSql(): string {
  return `select (select count(*)::int from public.people) as people, (select count(*)::int from public.families) as families,
       (select count(*)::int from public.unions) as couples, (select count(*)::int from public.parent_links) as parent_links,
       (select count(*)::int from public.sibling_places) as sibling_places, (select count(*)::int from public.person_claims) as accounts_linked`;
}

/** One statement that shows which sample person an account was linked to, and when. */
export function linkedSql(data: TreeData, personId: string): string {
  return `select i.given, i.surname, c.claimed_at from public.person_claims c join public.person_identity i on i.person_id = c.person_id
 where c.person_id = ${lit(seedIds(data).person.get(personId)!)}`;
}

/** One statement that puts a sample person's work back as the sample has it. */
export function restoreWorkSql(data: TreeData, personId: string): string {
  const person = data.people.find((p) => p.id === personId)!;
  return `update public.person_about set occupation = ${lit(person.occupation)} where person_id = ${lit(seedIds(data).person.get(personId)!)}`;
}

/** One statement that removes one person, by database id, and everything that hangs on them. */
export function removePersonSql(id: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error(`Not a person’s id: ${id}`);
  return `delete from public.people where id = ${lit(id)}`;
}
