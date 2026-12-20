import { describe, expect, it } from 'vitest';
import { sampleData } from '../data/sample';
import { buildGraph } from './graph';
import { englishWord, kinshipBetween, kinshipFrom, shortLabel } from './kinship';
import { CARD_W, computeLayout } from './layout';
import { canEdit, canSee, closeness } from './privacy';
import { addRelative, isTreeData, removePerson } from './store';

const data = sampleData();
const g = buildGraph(data);
const roman = (from: string, to: string) => kinshipBetween(g, from, to)?.roman;

describe('sample family', () => {
  it('has about sixty people who all exist where they are referenced', () => {
    expect(data.people.length).toBe(58);
    expect(new Set(data.people.map((p) => p.id)).size).toBe(58);
    for (const p of data.people) for (const parent of p.parents) expect(g.byId.has(parent)).toBe(true);
    for (const u of data.unions) expect(g.byId.has(u.a) && g.byId.has(u.b)).toBe(true);
    expect(isTreeData(data)).toBe(true);
  });
});

describe('kinship names', () => {
  it.each([
    ['arjun', 'suresh', 'Pita'],
    ['arjun', 'meena', 'Maa'],
    ['arjun', 'ramprasad', 'Dada'],
    ['arjun', 'savitri', 'Dadi'],
    ['arjun', 'harishankar', 'Nana'],
    ['arjun', 'shanti', 'Nani'],
    ['arjun', 'mahesh', 'Tau'],
    ['arjun', 'kamla', 'Tai'],
    ['arjun', 'dinesh', 'Chacha'],
    ['arjun', 'rashmi', 'Chachi'],
    ['arjun', 'sudha', 'Bua'],
    ['arjun', 'vinod', 'Phupha'],
    ['arjun', 'prakash', 'Mama'],
    ['arjun', 'sunita', 'Mami'],
    ['arjun', 'lata', 'Mausi'],
    ['arjun', 'rakesh', 'Mausa'],
    ['arjun', 'rajesh', 'Chachera Bhai'],
    ['arjun', 'neha', 'Chacheri Behen'],
    ['arjun', 'ankit', 'Phuphera Bhai'],
    ['arjun', 'vikram', 'Mamera Bhai'],
    ['arjun', 'isha', 'Mauseri Behen'],
    ['arjun', 'pooja', 'Bhabhi'],
    ['arjun', 'amit', 'Jija'],
    ['arjun', 'aarav', 'Bhatija'],
    ['arjun', 'ira', 'Bhanji'],
    ['arjun', 'aditi', 'Chhoti Behen'],
    ['aditi', 'arjun', 'Bade Bhaiya'],
    ['arjun', 'ishita', 'Patni'],
    ['arjun', 'kabir', 'Beta'],
    ['aditi', 'ishita', 'Bhabhi'],
    ['aditi', 'kabir', 'Bhatija'],
    ['ishita', 'aditi', 'Nanad'],
    ['ishita', 'suresh', 'Sasur'],
    ['ishita', 'meena', 'Saas'],
    ['suresh', 'prakash', 'Saala'],
    ['suresh', 'sunita', 'Salhaj'],
    ['suresh', 'lata', 'Saali'],
    ['suresh', 'rakesh', 'Saadhu'],
    ['suresh', 'harishankar', 'Sasur'],
    ['meena', 'mahesh', 'Jeth'],
    ['meena', 'dinesh', 'Devar'],
    ['meena', 'kamla', 'Jethani'],
    ['meena', 'rashmi', 'Devrani'],
    ['meena', 'sudha', 'Nanad'],
    ['meena', 'vinod', 'Nandoi'],
    ['meena', 'ishita', 'Bahu'],
    ['suresh', 'kabir', 'Pota'],
    ['harishankar', 'arjun', 'Naati'],
    ['harishankar', 'suresh', 'Damaad'],
    ['harishankar', 'ramprasad', 'Samdhi'],
    ['savitri', 'shanti', 'Samdhan'],
    ['rohit', 'rashmi', 'Sauteli Maa'],
    ['rashmi', 'rohit', 'Sautela Beta'],
    ['rohit', 'anita', 'Maa'],
    ['priya', 'rohit', 'Sautela Bhai'],
    ['mahesh', 'arjun', 'Bhatija'],
    ['prakash', 'aditi', 'Bhanji'],
    ['aarav', 'arjun', 'Tau / Chacha'],
    ['megha', 'arjun', 'Jeth / Devar'],
    ['pooja', 'aditi', 'Nanad'],
    ['amit', 'arjun', 'Saala'],
    ['amit', 'priya', 'Saali'],
    ['kabir', 'neha', 'Bua'],
    ['kabir', 'vikram', 'Tau / Chacha'],
    ['reyansh', 'aditi', 'Bua'],
  ])('%s → %s is %s', (from, to, expected) => {
    expect(roman(from, to)).toBe(expected);
  });

  it('spells out the chain beside a name that is a second cousin', () => {
    const k = kinshipBetween(g, 'kabir', 'reyansh')!;
    expect(k.named).toBe(true);
    expect(k.hi).toBe('दूर के भाई');
    expect(k.descEn).toBe("father’s mother’s elder brother’s son’s son");
    expect(k.descHi).toBe('पिता की माँ के बड़े भाई के बेटे का बेटा');
  });

  it('marks elder and younger siblings in the spelled-out chain', () => {
    expect(kinshipBetween(g, 'arjun', 'kamla')!.descEn).toBe("father’s elder brother’s wife");
    expect(kinshipBetween(g, 'arjun', 'kamla')!.descHi).toBe('पिता के बड़े भाई की पत्नी');
  });

  it('gives the Indian word in roman letters with a short gloss', () => {
    expect(englishWord(kinshipBetween(g, 'mahesh', 'arjun'))).toBe('Bhatija (brother’s son)');
    expect(englishWord(kinshipBetween(g, 'arjun', 'kamla'))).toBe('Tai (father’s elder brother’s wife)');
    expect(englishWord(kinshipBetween(g, 'arjun', 'mahesh'))).toBe('Tau (father’s elder brother)');
    expect(englishWord(kinshipBetween(g, 'arjun', 'sudha'))).toBe('Bua (father’s sister)');
    expect(englishWord(kinshipBetween(g, 'arjun', 'prakash'))).toBe('Mama (mother’s brother)');
    expect(englishWord(kinshipBetween(g, 'harishankar', 'ramprasad'))).toBe('Samdhi (child’s father-in-law)');
    expect(englishWord(kinshipBetween(g, 'arjun', 'arjun'))).toBe('');
  });

  it('writes the relation as one line, name then English word', () => {
    expect(shortLabel(kinshipBetween(g, 'arjun', 'megha'), 'hi')).toBe('भाभी');
    expect(shortLabel(kinshipBetween(g, 'arjun', 'megha'), 'en')).toBe('Bhabhi (cousin’s wife)');
    expect(shortLabel(kinshipBetween(g, 'arjun', 'arjun'), 'hi')).toBe('आप');
    expect(shortLabel(kinshipBetween(g, 'kabir', 'reyansh'), 'hi')).toBe('दूर के भाई');
    expect(shortLabel(kinshipBetween(g, 'kabir', 'reyansh'), 'en')).toBe('Door ke Bhai (second cousin)');
  });

  it('reaches everyone in the sample from one person', () => {
    expect(kinshipFrom(g, 'arjun').size).toBe(58);
  });
});

describe('layout', () => {
  const layout = computeLayout(data, g);

  it('places everyone without overlap', () => {
    expect(layout.cards.size).toBe(58);
    const cards = [...layout.cards.values()];
    for (const a of cards) {
      for (const b of cards) {
        if (a.id < b.id && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(CARD_W);
      }
    }
  });

  it('puts children one row below their parents and partners on the same row', () => {
    for (const p of data.people) {
      for (const parent of g.parents.get(p.id)!) expect(layout.cards.get(p.id)!.gen).toBe(layout.cards.get(parent)!.gen + 1);
    }
    for (const u of g.unions) expect(layout.cards.get(u.a)!.gen).toBe(layout.cards.get(u.b)!.gen);
  });

  it('seats the Mishra tree beside Meena, who joins the two families', () => {
    const meena = layout.cards.get('meena')!;
    const sharmaSecondRow = ['mahesh', 'kamla', 'sudha', 'vinod', 'rekha', 'anil', 'dinesh', 'anita', 'rashmi', 'suresh'];
    for (const id of sharmaSecondRow) expect(layout.cards.get(id)!.x).toBeLessThan(meena.x);
    expect(layout.cards.get('prakash')!.x).toBeGreaterThan(meena.x);
    expect(layout.childLinks.get('meena')!.far).toBe(true);
  });

  it('survives a parent loop in bad data', () => {
    const broken = structuredClone(data);
    broken.people.find((p) => p.id === 'ramprasad')!.parents = ['kabir'];
    const bg = buildGraph(broken);
    expect(computeLayout(broken, bg).cards.size).toBe(58);
  });
});

describe('privacy', () => {
  const person = (id: string) => g.byId.get(id)!;

  it('ranks how near the viewer is', () => {
    expect(closeness(data, g, 'arjun', 'arjun')).toBe('self');
    expect(closeness(data, g, 'arjun', 'aditi')).toBe('close');
    expect(closeness(data, g, 'arjun', 'mahesh')).toBe('family');
    expect(closeness(data, g, 'arjun', 'prakash')).toBe('family');
    expect(closeness(data, g, 'mahesh', 'prakash')).toBe('linked');
  });

  it('shares contact details with close family by default', () => {
    expect(canSee(data, g, 'suresh', person('arjun'), 'contact')).toBe(true);
    expect(canSee(data, g, 'mahesh', person('arjun'), 'contact')).toBe(false);
    expect(canSee(data, g, 'mahesh', person('arjun'), 'heritage')).toBe(true);
    expect(canSee(data, g, 'prakash', person('mahesh'), 'heritage')).toBe(false);
    expect(canSee(data, g, 'prakash', person('mahesh'), 'identity')).toBe(true);
  });

  it('respects a person’s own choices', () => {
    expect(canSee(data, g, 'suresh', person('aditi'), 'contact')).toBe(false);
    expect(canSee(data, g, 'mahesh', person('harishankar'), 'contact')).toBe(true);
    expect(canSee(data, g, 'mahesh', person('shreya'), 'identity')).toBe(false);
  });

  it('hides children from linked families', () => {
    expect(canSee(data, g, 'mahesh', person('reyansh'), 'identity')).toBe(false);
    expect(canSee(data, g, 'prakash', person('reyansh'), 'identity')).toBe(true);
  });

  it('lets the person, their family admins and a child’s parents edit', () => {
    expect(canEdit(data, g, 'arjun', person('mahesh'))).toBe(true);
    expect(canEdit(data, g, 'arjun', person('prakash'))).toBe(false);
    expect(canEdit(data, g, 'vikram', person('reyansh'))).toBe(true);
    expect(canEdit(data, g, 'vikram', person('prakash'))).toBe(false);
    expect(canEdit(data, g, 'aditi', person('aditi'))).toBe(true);
  });
});

describe('editing', () => {
  it('adds a child to both parents', () => {
    const out = addRelative(data, 'child', 'karan', { given: 'Naina', surname: 'Shukla', gender: 'f', otherParentId: 'megha' })!;
    const child = out.data.people.find((p) => p.id === out.id)!;
    expect(child.parents).toEqual(['karan', 'megha']);
    expect(kinshipBetween(buildGraph(out.data), 'arjun', out.id)?.roman).toBe('Bhatiji');
  });

  it('adds a second parent as the partner of the first', () => {
    const one = addRelative(data, 'parent', 'ishita', { given: 'Ramesh', surname: 'Dubey', gender: 'm' })!;
    const two = addRelative(one.data, 'parent', 'ishita', { given: 'Usha', surname: 'Dubey', gender: 'f' })!;
    expect(two.data.unions.some((u) => u.a === one.id && u.b === two.id)).toBe(true);
    expect(addRelative(two.data, 'parent', 'ishita', { given: 'X', surname: '', gender: 'o' })).toBeNull();
    const graph = buildGraph(two.data);
    expect(kinshipBetween(graph, 'arjun', one.id)?.roman).toBe('Sasur');
    expect(computeLayout(two.data, graph).cards.size).toBe(60);
  });

  it('removes a person and every reference to them, but never the owner', () => {
    const out = removePerson(data, 'mahesh');
    expect(out.people.some((p) => p.id === 'mahesh')).toBe(false);
    expect(out.people.find((p) => p.id === 'rajesh')!.parents).toEqual(['kamla']);
    expect(out.unions.some((u) => u.a === 'mahesh' || u.b === 'mahesh')).toBe(false);
    expect(out.families.find((f) => f.id === 'sharma')!.admins).toEqual(['arjun']);
    expect(removePerson(data, 'arjun')).toBe(data);
  });
});
