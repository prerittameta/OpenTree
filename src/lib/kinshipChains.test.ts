import { describe, expect, it } from 'vitest';
import { TERMS } from '../data/kinshipTerms';
import type { Gender, Person, TreeData } from '../types';
import { buildGraph } from './graph';
import { kinshipBetween, kinshipFrom, shortLabel } from './kinship';

const people: Person[] = [];
const unions: TreeData['unions'] = [];

function add(id: string, gender: Gender, parents: string[] = [], birthDate?: string): string {
  people.push({ id, given: id, surname: '', gender, parents, families: ['f'], ...(birthDate ? { birthDate } : {}) });
  return id;
}

function couple(a: string, b: string) {
  unions.push({ id: `${a}-${b}`, a, b });
}

// The viewer's father's side.
add('gggf', 'm');
add('ggf', 'm', ['gggf']);
add('dada', 'm', ['ggf'], '1930');
add('dadaBrElder', 'm', ['ggf'], '1925');
add('dadaBrYoung', 'm', ['ggf'], '1935');
add('dadaBrUnknown', 'm', ['ggf']);
add('dadaSis', 'f', ['ggf'], '1932');
add('dadaBrElderWife', 'f');
add('dadaBrYoungWife', 'f');
add('dadaSisHusband', 'm');
couple('dadaBrElder', 'dadaBrElderWife');
couple('dadaBrYoung', 'dadaBrYoungWife');
couple('dadaSis', 'dadaSisHusband');

add('dadiF', 'm');
add('dadi', 'f', ['dadiF']);
add('dadiBro', 'm', ['dadiF']);
add('dadiBroWife', 'f');
add('dadiSis', 'f', ['dadiF']);
add('dadiSisHusband', 'm');
couple('dada', 'dadi');
couple('dadiBro', 'dadiBroWife');
couple('dadiSis', 'dadiSisHusband');

add('dad', 'm', ['dada', 'dadi'], '1960');
add('dadBrElder', 'm', ['dada', 'dadi'], '1955');
add('dadBrYoung', 'm', ['dada', 'dadi'], '1965');
add('dadSis', 'f', ['dada', 'dadi'], '1962');
add('dadBrElderWife', 'f');
add('dadBrYoungWife', 'f');
add('dadSisHusband', 'm');
couple('dadBrElder', 'dadBrElderWife');
couple('dadBrYoung', 'dadBrYoungWife');
couple('dadSis', 'dadSisHusband');

// The viewer's mother's side.
add('nanaF', 'm');
add('nana', 'm', ['nanaF'], '1930');
add('nanaBrElder', 'm', ['nanaF'], '1925');
add('nanaBrYoung', 'm', ['nanaF'], '1935');
add('nanaSis', 'f', ['nanaF'], '1932');
add('nanaBrElderWife', 'f');
add('nanaBrYoungWife', 'f');
add('nanaSisHusband', 'm');
couple('nanaBrElder', 'nanaBrElderWife');
couple('nanaBrYoung', 'nanaBrYoungWife');
couple('nanaSis', 'nanaSisHusband');

add('naniF', 'm');
add('nani', 'f', ['naniF']);
add('naniBro', 'm', ['naniF']);
add('naniBroWife', 'f');
add('naniSis', 'f', ['naniF']);
add('naniSisHusband', 'm');
couple('nana', 'nani');
couple('naniBro', 'naniBroWife');
couple('naniSis', 'naniSisHusband');

add('mum', 'f', ['nana', 'nani']);
add('mumBro', 'm', ['nana', 'nani']);
add('mumBroWife', 'f');
add('mumSis', 'f', ['nana', 'nani']);
add('mumSisHusband', 'm');
couple('mumBro', 'mumBroWife');
couple('mumSis', 'mumSisHusband');
couple('dad', 'mum');

// The viewer, a brother and two sisters, and their husbands and wives.
add('me', 'm', ['dad', 'mum'], '1990');
add('elderBro', 'm', ['dad', 'mum'], '1988');
add('youngBro', 'm', ['dad', 'mum'], '1994');
add('elderSis', 'f', ['dad', 'mum'], '1985');
add('youngSis', 'f', ['dad', 'mum'], '1996');
add('elderBroWife', 'f');
add('youngBroWife', 'f');
add('elderSisHusband', 'm');
add('youngSisHusband', 'm');
couple('elderBro', 'elderBroWife');
couple('youngBro', 'youngBroWife');
couple('elderSis', 'elderSisHusband');
couple('youngSis', 'youngSisHusband');

// Second cousins, through a grandparent's brother or sister.
add('dbeSon', 'm', ['dadaBrElder']);
add('dbeSonSon', 'm', ['dbeSon']);
add('dbeSonDau', 'f', ['dbeSon']);
add('dsDau', 'f', ['dadaSis']);
add('dsDauSon', 'm', ['dsDau']);
add('naniSisDau', 'f', ['naniSis']);
add('naniSisDauDau', 'f', ['naniSisDau']);

// A third cousin, which has no name of its own.
add('ggfBro', 'm', ['gggf']);
add('thirdA', 'm', ['ggfBro']);
add('thirdB', 'm', ['thirdA']);
add('thirdC', 'm', ['thirdB']);

// The viewer's wife and her parents' brothers and sisters.
add('wfF', 'm');
add('wf', 'm', ['wfF'], '1960');
add('wfBrElder', 'm', ['wfF'], '1955');
add('wfBrYoung', 'm', ['wfF'], '1965');
add('wfBrYoungWife', 'f');
add('wfSis', 'f', ['wfF']);
add('wmF', 'm');
add('wm', 'f', ['wmF']);
add('wmBro', 'm', ['wmF']);
add('wmSis', 'f', ['wmF']);
add('wmSisHusband', 'm');
add('wife', 'f', ['wf', 'wm']);
couple('wf', 'wm');
couple('wfBrYoung', 'wfBrYoungWife');
couple('wmSis', 'wmSisHusband');
couple('me', 'wife');

// Their children and grandchildren, and the people those children and grandchildren married.
add('son', 'm', ['me', 'wife']);
add('daughter', 'f', ['me', 'wife']);
add('swF', 'm');
add('sonWife', 'f', ['swF']);
add('sonWifeBro', 'm', ['swF']);
add('sonWifeSis', 'f', ['swF']);
add('dhF', 'm');
add('daughterHusband', 'm', ['dhF']);
add('dhBro', 'm', ['dhF']);
add('dhSis', 'f', ['dhF']);
couple('son', 'sonWife');
couple('daughter', 'daughterHusband');

add('grandSon', 'm', ['son', 'sonWife']);
add('grandDau', 'f', ['son', 'sonWife']);
add('dGrandSon', 'm', ['daughter', 'daughterHusband']);
add('dGrandDau', 'f', ['daughter', 'daughterHusband']);
add('grandSonWife', 'f');
add('grandDauHusband', 'm');
add('dGrandSonWife', 'f');
add('dGrandDauHusband', 'm');
couple('grandSon', 'grandSonWife');
couple('grandDau', 'grandDauHusband');
couple('dGrandSon', 'dGrandSonWife');
couple('dGrandDau', 'dGrandDauHusband');

const tree: TreeData = {
  version: 1,
  people,
  unions,
  families: [{ id: 'f', name: 'F', color: 'marigold', admins: ['me'] }],
  links: [],
  meId: 'me',
};
const g = buildGraph(tree);

const kin = (from: string, to: string) => kinshipBetween(g, from, to)!;

// [viewer, relative, Hindi, roman, English line]
const CHAINS: [string, string, string, string, string][] = [
  // Grandparents' brothers and sisters, and their husbands and wives
  ['me', 'dadaBrElder', 'बड़े दादा', 'Bade Dada', 'Bade Dada (father’s father’s elder brother)'],
  ['me', 'dadaBrYoung', 'छोटे दादा', 'Chhote Dada', 'Chhote Dada (father’s father’s younger brother)'],
  ['me', 'dadaBrUnknown', 'दादा के भाई', 'Dada ke Bhai', 'Dada ke Bhai (father’s father’s brother)'],
  ['me', 'dadaBrElderWife', 'बड़ी दादी', 'Badi Dadi', 'Badi Dadi (father’s father’s elder brother’s wife)'],
  ['me', 'dadaBrYoungWife', 'छोटी दादी', 'Chhoti Dadi', 'Chhoti Dadi (father’s father’s younger brother’s wife)'],
  ['me', 'dadaSis', 'बुआ दादी', 'Bua Dadi', 'Bua Dadi (father’s father’s sister)'],
  ['me', 'dadaSisHusband', 'फूफा दादा', 'Phupha Dada', 'Phupha Dada (father’s father’s sister’s husband)'],
  ['me', 'dadiBro', 'दादी के भाई', 'Dadi ke Bhai', 'Dadi ke Bhai (father’s mother’s brother)'],
  ['me', 'dadiBroWife', 'दादी के भाई की पत्नी', 'Dadi ke Bhai ki Patni', 'Dadi ke Bhai ki Patni (father’s mother’s brother’s wife)'],
  ['me', 'dadiSis', 'दादी की बहन', 'Dadi ki Behen', 'Dadi ki Behen (father’s mother’s sister)'],
  ['me', 'dadiSisHusband', 'दादी की बहन के पति', 'Dadi ki Behen ke Pati', 'Dadi ki Behen ke Pati (father’s mother’s sister’s husband)'],
  ['me', 'nanaBrElder', 'बड़े नाना', 'Bade Nana', 'Bade Nana (mother’s father’s elder brother)'],
  ['me', 'nanaBrYoung', 'छोटे नाना', 'Chhote Nana', 'Chhote Nana (mother’s father’s younger brother)'],
  ['me', 'nanaBrElderWife', 'बड़ी नानी', 'Badi Nani', 'Badi Nani (mother’s father’s elder brother’s wife)'],
  ['me', 'nanaBrYoungWife', 'छोटी नानी', 'Chhoti Nani', 'Chhoti Nani (mother’s father’s younger brother’s wife)'],
  ['me', 'nanaSis', 'नाना की बहन', 'Nana ki Behen', 'Nana ki Behen (mother’s father’s sister)'],
  ['me', 'nanaSisHusband', 'नाना की बहन के पति', 'Nana ki Behen ke Pati', 'Nana ki Behen ke Pati (mother’s father’s sister’s husband)'],
  ['me', 'naniBro', 'नानी के भाई', 'Nani ke Bhai', 'Nani ke Bhai (mother’s mother’s brother)'],
  ['me', 'naniBroWife', 'नानी के भाई की पत्नी', 'Nani ke Bhai ki Patni', 'Nani ke Bhai ki Patni (mother’s mother’s brother’s wife)'],
  ['me', 'naniSis', 'नानी की बहन', 'Nani ki Behen', 'Nani ki Behen (mother’s mother’s sister)'],
  ['me', 'naniSisHusband', 'नानी की बहन के पति', 'Nani ki Behen ke Pati', 'Nani ki Behen ke Pati (mother’s mother’s sister’s husband)'],

  // Second cousins
  ['me', 'dbeSonSon', 'दूर के भाई', 'Door ke Bhai', 'Door ke Bhai (second cousin)'],
  ['me', 'dbeSonDau', 'दूर की बहन', 'Door ki Behen', 'Door ki Behen (second cousin)'],
  ['me', 'dsDauSon', 'दूर के भाई', 'Door ke Bhai', 'Door ke Bhai (second cousin)'],
  ['me', 'naniSisDauDau', 'दूर की बहन', 'Door ki Behen', 'Door ki Behen (second cousin)'],

  // A husband's parents' brothers and sisters, seen by the wife
  ['wife', 'dadBrElder', 'ताऊ ससुर', 'Tau Sasur', 'Tau Sasur (husband’s father’s elder brother)'],
  ['wife', 'dadBrYoung', 'चाचा ससुर', 'Chacha Sasur', 'Chacha Sasur (husband’s father’s younger brother)'],
  ['wife', 'dadBrElderWife', 'ताई सास', 'Tai Saas', 'Tai Saas (husband’s father’s elder brother’s wife)'],
  ['wife', 'dadBrYoungWife', 'चाची सास', 'Chachi Saas', 'Chachi Saas (husband’s father’s younger brother’s wife)'],
  ['wife', 'dadSis', 'बुआ सास', 'Bua Saas', 'Bua Saas (husband’s father’s sister)'],
  ['wife', 'dadSisHusband', 'फूफा ससुर', 'Phupha Sasur', 'Phupha Sasur (husband’s father’s sister’s husband)'],
  ['wife', 'mumBro', 'मामा ससुर', 'Mama Sasur', 'Mama Sasur (husband’s mother’s brother)'],
  ['wife', 'mumBroWife', 'मामी सास', 'Mami Saas', 'Mami Saas (husband’s mother’s brother’s wife)'],
  ['wife', 'mumSis', 'मौसी सास', 'Mausi Saas', 'Mausi Saas (husband’s mother’s sister)'],
  ['wife', 'mumSisHusband', 'मौसा ससुर', 'Mausa Sasur', 'Mausa Sasur (husband’s mother’s sister’s husband)'],

  // A wife's parents' brothers and sisters, seen by the husband
  ['me', 'wfBrElder', 'ताऊ ससुर', 'Tau Sasur', 'Tau Sasur (wife’s father’s elder brother)'],
  ['me', 'wfBrYoungWife', 'चाची सास', 'Chachi Saas', 'Chachi Saas (wife’s father’s younger brother’s wife)'],
  ['me', 'wfSis', 'बुआ सास', 'Bua Saas', 'Bua Saas (wife’s father’s sister)'],
  ['me', 'wmBro', 'मामा ससुर', 'Mama Sasur', 'Mama Sasur (wife’s mother’s brother)'],
  ['me', 'wmSis', 'मौसी सास', 'Mausi Saas', 'Mausi Saas (wife’s mother’s sister)'],
  ['me', 'wmSisHusband', 'मौसा ससुर', 'Mausa Sasur', 'Mausa Sasur (wife’s mother’s sister’s husband)'],

  // The brothers and sisters of a son's wife or a daughter's husband
  ['me', 'sonWifeBro', 'बहू का भाई', 'Bahu ka Bhai', 'Bahu ka Bhai (son’s wife’s brother)'],
  ['me', 'sonWifeSis', 'बहू की बहन', 'Bahu ki Behen', 'Bahu ki Behen (son’s wife’s sister)'],
  ['me', 'dhBro', 'दामाद का भाई', 'Damaad ka Bhai', 'Damaad ka Bhai (daughter’s husband’s brother)'],
  ['me', 'dhSis', 'दामाद की बहन', 'Damaad ki Behen', 'Damaad ki Behen (daughter’s husband’s sister)'],

  // A grandchild's husband or wife
  ['me', 'grandSonWife', 'पोता बहू', 'Pota Bahu', 'Pota Bahu (son’s son’s wife)'],
  ['me', 'grandDauHusband', 'पोती दामाद', 'Poti Damaad', 'Poti Damaad (son’s daughter’s husband)'],
  ['me', 'dGrandSonWife', 'नाती बहू', 'Naati Bahu', 'Naati Bahu (daughter’s son’s wife)'],
  ['me', 'dGrandDauHusband', 'नातिन दामाद', 'Naatin Damaad', 'Naatin Damaad (daughter’s daughter’s husband)'],

  // One regional choice: जीजा for any sister's husband, भाभी for any brother's wife
  ['me', 'elderSisHusband', 'जीजा', 'Jija', 'Jija (sister’s husband)'],
  ['me', 'youngSisHusband', 'जीजा', 'Jija', 'Jija (sister’s husband)'],
  ['me', 'elderBroWife', 'भाभी', 'Bhabhi', 'Bhabhi (brother’s wife)'],
  ['me', 'youngBroWife', 'भाभी', 'Bhabhi', 'Bhabhi (brother’s wife)'],

  // Names that already existed now read with the Indian word first in English
  ['me', 'dadBrElder', 'ताऊ', 'Tau', 'Tau (father’s elder brother)'],
  ['me', 'dadSis', 'बुआ', 'Bua', 'Bua (father’s sister)'],
  ['me', 'mumBro', 'मामा', 'Mama', 'Mama (mother’s brother)'],
  ['me', 'mumSisHusband', 'मौसा', 'Mausa', 'Mausa (mother’s sister’s husband)'],
  ['me', 'dada', 'दादा', 'Dada', 'Dada (paternal grandfather)'],
];

describe('relation names for the longer chains', () => {
  it.each(CHAINS)('%s → %s is %s', (from, to, hi, roman, en) => {
    const k = kin(from, to);
    expect(k.named).toBe(true);
    expect(k.hi).toBe(hi);
    expect(k.roman).toBe(roman);
    expect(shortLabel(k, 'hi')).toBe(hi);
    expect(shortLabel(k, 'en')).toBe(en);
  });

  it('never falls back to Relative for a chain that now has a name', () => {
    for (const [from, to] of CHAINS) {
      expect(shortLabel(kin(from, to), 'hi')).not.toBe('रिश्तेदार');
      expect(shortLabel(kin(from, to), 'en')).not.toBe('Relative');
    }
  });

  it('keeps Hindi mode to Hindi only', () => {
    for (const [from, to] of CHAINS) expect(shortLabel(kin(from, to), 'hi')).not.toMatch(/[A-Za-z]/);
  });
});

describe('English mode shows the roman word', () => {
  it('writes every named relation as the Indian word with a gloss in brackets, on one line', () => {
    let named = 0;
    for (const k of kinshipFrom(g, 'me').values()) {
      if (!k.steps.length || !k.named) continue;
      named++;
      const label = shortLabel(k, 'en');
      expect(label, k.to).toMatch(/^[A-Z][^()\n]* \([^()\n]+\)$/);
      expect(label.startsWith(k.roman), k.to).toBe(true);
    }
    expect(named).toBeGreaterThan(50);
  });

  it('no longer reads as a bare Uncle, Aunt or Cousin', () => {
    for (const id of ['dadBrElder', 'dadSis', 'mumBro', 'mumSis', 'dbeSonSon']) {
      expect(shortLabel(kin('me', id), 'en')).not.toMatch(/^(Uncle|Aunt|Cousin|Relative)$/);
    }
  });
});

describe('a chain with no name of its own', () => {
  it('still reads as a relative, and spells the chain out', () => {
    const k = kin('me', 'thirdC');
    expect(k.named).toBe(false);
    expect(shortLabel(k, 'hi')).toBe('रिश्तेदार');
    expect(shortLabel(k, 'en')).toBe('Relative');
    expect(k.descEn).toBe('father’s father’s father’s brother’s son’s son’s son');
  });
});

describe('the table of terms', () => {
  it('has a Hindi word, a roman word and a gloss for every entry', () => {
    for (const [key, [hi, roman, en]] of Object.entries(TERMS)) {
      expect(hi, key).not.toBe('');
      expect(roman, key).not.toBe('');
      expect(en, key).not.toBe('');
    }
  });

  it('uses जीजा and never बहनोई', () => {
    expect(Object.values(TERMS).some((t) => t[0] === 'बहनोई' || t[1] === 'Behnoi')).toBe(false);
  });
});
