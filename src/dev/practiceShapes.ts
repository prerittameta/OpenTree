/**
 * Practice-only family shapes the sample does not contain: a marriage that ended,
 * partners who did not marry, a third marriage, a lone step-parent, and a profile
 * on hold. The sample file and the hosted database are not changed.
 */
import type { Db } from '../db/harness';
import { asAccount } from './sqlStore';

export async function applyPracticeShapes(db: Db): Promise<void> {
  const ready = await db.admin(`select 1 from person_identity where given = 'Lata' and surname = 'Sharma'`);
  if (ready.length) return;
  const rajesh = db.union('rajesh', 'pooja');
  const gaurav = db.union('gaurav', 'swati');
  await db.admin(
    `update union_details set ended_by = 'separation', ended_on = '2016' where union_id = $1`,
    [rajesh],
  );
  await db.admin(`update union_details set kind = 'partners' where union_id = $1`, [gaurav]);

  const sharma = db.family('sharma');
  const sneha = db.person('sneha');
  const dev = crypto.randomUUID();
  const mohan = crypto.randomUUID();
  const lata = crypto.randomUUID();
  const dinesh = db.person('dinesh');
  for (const [id, given, gender] of [
    [dev, 'Dev', 'm'],
    [mohan, 'Mohan', 'm'],
    [lata, 'Lata', 'f'],
  ] as const) {
    await db.admin('insert into people (id) values ($1)', [id]);
    await db.admin('update people set gender = $2 where id = $1', [id, gender]);
    await db.admin(`update person_identity set given = $2, surname = 'Sharma' where person_id = $1`, [id, given]);
    await db.admin('insert into family_members (family_id, person_id) values ($1, $2)', [sharma, id]);
  }
  await db.admin(`insert into parent_links (child_id, parent_id, kind) values ($1, $2, 'birth'), ($1, $3, 'step')`, [dev, sneha, mohan]);
  const pair = [dinesh, lata].sort();
  await db.admin('insert into unions (partner_a, partner_b) values ($1, $2)', pair);
  await db.admin(
    `update union_details
        set kind = 'married', married_on = '2010',
            partner_a_order = case when partner_a = $3 then 3 else 1 end,
            partner_b_order = case when partner_b = $3 then 3 else 1 end
       from unions
      where union_details.union_id = unions.id and unions.partner_a = $1 and unions.partner_b = $2`,
    [pair[0], pair[1], dinesh],
  );

  await db.pg.transaction((tx) =>
    asAccount(tx, db.user('arjun'), (store) =>
      store.call('ask_to_add_relative', {
        base_id: db.person('arjun'),
        kind: 'sibling',
        given: 'Kabir',
        surname: 'Sharma',
        gender: 'm',
      }),
    ),
  );
}
