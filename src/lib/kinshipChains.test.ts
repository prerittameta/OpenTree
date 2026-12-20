import { describe, expect, it } from 'vitest';
import { TERMS } from '../data/kinshipTerms';
import type { Gender, Person, TreeData } from '../types';
import { buildGraph } from './graph';
import { englishWord, kinshipBetween, kinshipFrom, shortLabel } from './kinship';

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
add('dadBrUnknown', 'm', ['dada', 'dadi']);
add('dadSis', 'f', ['dada', 'dadi'], '1962');
add('dadBrElderWife', 'f');
add('dadBrYoungWife', 'f');
add('dadBrUnknownWife', 'f');
add('dadSisHusband', 'm');
couple('dadBrElder', 'dadBrElderWife');
couple('dadBrYoung', 'dadBrYoungWife');
couple('dadBrUnknown', 'dadBrUnknownWife');
couple('dadSis', 'dadSisHusband');

// The viewer's mother's side.
add('nanaF', 'm');
add('nana', 'm', ['nanaF'], '1930');
add('nanaBrElder', 'm', ['nanaF'], '1925');
add('nanaBrYoung', 'm', ['nanaF'], '1935');
add('nanaBrUnknown', 'm', ['nanaF']);
add('nanaSis', 'f', ['nanaF'], '1932');
add('nanaBrElderWife', 'f');
add('nanaBrYoungWife', 'f');
add('nanaBrUnknownWife', 'f');
add('nanaSisHusband', 'm');
couple('nanaBrElder', 'nanaBrElderWife');
couple('nanaBrYoung', 'nanaBrYoungWife');
couple('nanaBrUnknown', 'nanaBrUnknownWife');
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

add('mum', 'f', ['nana', 'nani'], '1962');
add('mumBro', 'm', ['nana', 'nani']);
add('mumBroWife', 'f');
add('mumBroElder', 'm', ['nana', 'nani'], '1958');
add('mumBroElderWife', 'f');
add('mumBroYoung', 'm', ['nana', 'nani'], '1966');
add('mumBroYoungWife', 'f');
add('mumSis', 'f', ['nana', 'nani']);
add('mumSisHusband', 'm');
couple('mumBro', 'mumBroWife');
couple('mumBroElder', 'mumBroElderWife');
couple('mumBroYoung', 'mumBroYoungWife');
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

// Their cousins on the mother's side, and nephews and nieces on both sides.
add('mumBroSon', 'm', ['mumBro', 'mumBroWife']);
add('mumBroDau', 'f', ['mumBro', 'mumBroWife']);
add('mumBroElderSon', 'm', ['mumBroElder', 'mumBroElderWife']);
add('mumBroElderDau', 'f', ['mumBroElder', 'mumBroElderWife']);
add('mumBroYoungSon', 'm', ['mumBroYoung', 'mumBroYoungWife']);
add('mumBroYoungDau', 'f', ['mumBroYoung', 'mumBroYoungWife']);
add('mumSisSon', 'm', ['mumSis', 'mumSisHusband']);
add('elderBroSon', 'm', ['elderBro', 'elderBroWife']);
add('youngBroDau', 'f', ['youngBro', 'youngBroWife']);
add('elderSisSon', 'm', ['elderSis', 'elderSisHusband']);
add('youngSisDau', 'f', ['youngSis', 'youngSisHusband']);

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

// Mother's side at a distance: Nana's brother, his son and the son's family.
add('nbSon', 'm', ['nanaBrUnknown', 'nanaBrUnknownWife']);
add('nbSonWife', 'f');
add('nbDau', 'f', ['nanaBrUnknown', 'nanaBrUnknownWife']);
add('nbDauHusband', 'm');
add('nbDauSon', 'm', ['nbDau', 'nbDauHusband']);
add('nbGrandSon', 'm', ['nbSon', 'nbSonWife']);
add('nbGrandDau', 'f', ['nbSon', 'nbSonWife']);
add('nbGrandSonSon', 'm', ['nbGrandSon']);
add('nbGrandSonDau', 'f', ['nbGrandSon']);
add('nbGrandDauSon', 'm', ['nbGrandDau']);
add('nbGrandDauDau', 'f', ['nbGrandDau']);
add('nbGrandSonWife', 'f');
couple('nbSon', 'nbSonWife');
couple('nbDau', 'nbDauHusband');
couple('nbGrandSon', 'nbGrandSonWife');

// Father's side at a distance: Dada's brother, his sons and daughter and their families.
add('dadaBrUnknownWife', 'f');
couple('dadaBrUnknown', 'dadaBrUnknownWife');
add('dbSonElder', 'm', ['dadaBrUnknown', 'dadaBrUnknownWife'], '1955');
add('dbSonElderWife', 'f');
add('dbSonYoung', 'm', ['dadaBrUnknown', 'dadaBrUnknownWife'], '1966');
add('dbSonYoungWife', 'f');
add('dbDau', 'f', ['dadaBrUnknown', 'dadaBrUnknownWife']);
add('dbDauHusband', 'm');
add('dbDauSon', 'm', ['dbDau', 'dbDauHusband']);
add('dbGrandSon', 'm', ['dbSonElder', 'dbSonElderWife']);
add('dbGrandDau', 'f', ['dbSonElder', 'dbSonElderWife']);
add('dbGrandSonSon', 'm', ['dbGrandSon']);
add('dbGrandSonDau', 'f', ['dbGrandSon']);
add('dbGrandDauSon', 'm', ['dbGrandDau']);
add('dbGrandDauDau', 'f', ['dbGrandDau']);
add('dbGrandSonWife', 'f');
couple('dbSonElder', 'dbSonElderWife');
couple('dbSonYoung', 'dbSonYoungWife');
couple('dbDau', 'dbDauHusband');
couple('dbGrandSon', 'dbGrandSonWife');

// Both sides: the viewer's father and mother are cousins, so an uncle of the father is also a mama.
add('gcA', 'm');
add('cb1', 'm', ['gcA']);
add('cb2', 'm', ['gcA']);
add('bFather', 'm', ['cb1'], '1960');
add('bUncleElder', 'm', ['cb1'], '1950');
add('bUncle', 'm', ['cb1']);
add('bUncleWife', 'f');
add('bAunt', 'f', ['cb1']);
add('bAuntHusband', 'm');
add('bMother', 'f', ['cb2']);
add('bMe', 'm', ['bFather', 'bMother']);
add('bCousin', 'm', ['bUncle', 'bUncleWife']);
add('bCousinDau', 'f', ['bUncle', 'bUncleWife']);
couple('bUncle', 'bUncleWife');
couple('bAunt', 'bAuntHusband');
couple('bFather', 'bMother');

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

// [viewer, relative, Hindi, roman]. English mode shows the roman word alone.
const CHAINS: [string, string, string, string][] = [
  // Grandparents' brothers and sisters, and their husbands and wives
  ['me', 'dadaBrElder', 'बड़े दादा', 'Bade Dada'],
  ['me', 'dadaBrYoung', 'छोटे दादा', 'Chhote Dada'],
  ['me', 'dadaBrUnknown', 'दादा', 'Dada'],
  ['me', 'dadaBrElderWife', 'बड़ी दादी', 'Badi Dadi'],
  ['me', 'dadaBrYoungWife', 'छोटी दादी', 'Chhoti Dadi'],
  ['me', 'dadaSis', 'बुआ दादी', 'Bua Dadi'],
  ['me', 'dadaSisHusband', 'फूफा दादा', 'Fufa Dada'],
  ['me', 'dadiBro', 'दादा', 'Dada'],
  ['me', 'dadiBroWife', 'दादी', 'Dadi'],
  ['me', 'dadiSis', 'दादी', 'Dadi'],
  ['me', 'dadiSisHusband', 'दादा', 'Dada'],
  ['me', 'nanaBrElder', 'बड़े नाना', 'Bade Nana'],
  ['me', 'nanaBrYoung', 'छोटे नाना', 'Chhote Nana'],
  ['me', 'nanaBrElderWife', 'बड़ी नानी', 'Badi Nani'],
  ['me', 'nanaBrYoungWife', 'छोटी नानी', 'Chhoti Nani'],
  ['me', 'nanaSis', 'नानी', 'Nani'],
  ['me', 'nanaSisHusband', 'नाना', 'Nana'],
  ['me', 'naniBro', 'नाना', 'Nana'],
  ['me', 'naniBroWife', 'नानी', 'Nani'],
  ['me', 'naniSis', 'नानी', 'Nani'],
  ['me', 'naniSisHusband', 'नाना', 'Nana'],

  // Father's brothers are told apart by birth year, and read Chacha when it is not known
  ['me', 'dadBrYoung', 'चाचा', 'Chacha'],
  ['me', 'dadBrUnknown', 'चाचा', 'Chacha'],
  ['me', 'dadBrElderWife', 'ताई', 'Tai'],
  ['me', 'dadBrYoungWife', 'चाची', 'Chachi'],
  ['me', 'dadBrUnknownWife', 'चाची', 'Chachi'],

  // Mother's father's brother is Nana and his wife Nani; बड़े/छोटे only when the years say so
  ['me', 'nanaBrUnknown', 'नाना', 'Nana'],
  ['me', 'nanaBrUnknownWife', 'नानी', 'Nani'],

  // Mother's brother, his wife and his children, on the mama side
  ['me', 'mumBro', 'मामा', 'Mama'],
  ['me', 'mumBroWife', 'मामी', 'Mami'],
  ['me', 'mumBroElderWife', 'मामी', 'Mami'],
  ['me', 'mumBroYoungWife', 'मामी', 'Mami'],
  ['me', 'mumBroSon', 'ममेरा भाई', 'Mamera Bhai'],
  ['me', 'mumBroDau', 'ममेरी बहन', 'Mameri Behen'],
  ['me', 'mumSisSon', 'मौसेरा भाई', 'Mausera Bhai'],
  ['me', 'mumBroElderSon', 'ममेरा भाई', 'Mamera Bhai'],
  ['me', 'mumBroElderDau', 'ममेरी बहन', 'Mameri Behen'],
  ['me', 'mumBroYoungSon', 'ममेरा भाई', 'Mamera Bhai'],
  ['me', 'mumBroYoungDau', 'ममेरी बहन', 'Mameri Behen'],

  // Brothers' and sisters' children
  ['me', 'elderBroSon', 'भतीजा', 'Bhatija'],
  ['me', 'youngBroDau', 'भतीजी', 'Bhatiji'],
  ['me', 'elderSisSon', 'भांजा', 'Bhanja'],
  ['me', 'youngSisDau', 'भांजी', 'Bhanji'],

  // Second and third cousins take the cousin word of their parent's side, with no distance marker
  ['me', 'dbeSonSon', 'चचेरा भाई', 'Chachera Bhai'],
  ['me', 'dbeSonDau', 'चचेरी बहन', 'Chacheri Behen'],
  ['me', 'dsDauSon', 'फुफेरा भाई', 'Fufera Bhai'],
  ['me', 'naniSisDauDau', 'मौसेरी बहन', 'Mauseri Behen'],
  ['me', 'thirdA', 'दादा', 'Dada'],
  ['me', 'thirdB', 'चाचा', 'Chacha'],
  ['me', 'thirdC', 'चचेरा भाई', 'Chachera Bhai'],

  // Mother's side at a distance: Nana's brother and his family
  ['me', 'nbSon', 'मामा', 'Mama'],
  ['me', 'nbSonWife', 'मामी', 'Mami'],
  ['me', 'nbDau', 'मौसी', 'Mausi'],
  ['me', 'nbDauHusband', 'मौसा', 'Mausa'],
  ['me', 'nbGrandSon', 'ममेरा भाई', 'Mamera Bhai'],
  ['me', 'nbGrandDau', 'ममेरी बहन', 'Mameri Behen'],
  ['me', 'nbDauSon', 'मौसेरा भाई', 'Mausera Bhai'],
  ['me', 'nbGrandSonWife', 'भाभी', 'Bhabhi'],
  ['me', 'nbGrandSonSon', 'भतीजा', 'Bhatija'],
  ['me', 'nbGrandSonDau', 'भतीजी', 'Bhatiji'],
  ['me', 'nbGrandDauSon', 'भांजा', 'Bhanja'],
  ['me', 'nbGrandDauDau', 'भांजी', 'Bhanji'],
  ['nbGrandSon', 'nbSon', 'पिता', 'Pita'],

  // Father's side at a distance: Dada's brother and his family, Tau when older than the father
  ['me', 'dadaBrUnknownWife', 'दादी', 'Dadi'],
  ['me', 'dbSonElder', 'ताऊ', 'Tau'],
  ['me', 'dbSonElderWife', 'ताई', 'Tai'],
  ['me', 'dbSonYoung', 'चाचा', 'Chacha'],
  ['me', 'dbSonYoungWife', 'चाची', 'Chachi'],
  ['me', 'dbDau', 'बुआ', 'Bua'],
  ['me', 'dbDauHusband', 'फूफा', 'Fufa'],
  ['me', 'dbGrandSon', 'चचेरा भाई', 'Chachera Bhai'],
  ['me', 'dbGrandDau', 'चचेरी बहन', 'Chacheri Behen'],
  ['me', 'dbDauSon', 'फुफेरा भाई', 'Fufera Bhai'],
  ['me', 'dbGrandSonWife', 'भाभी', 'Bhabhi'],
  ['me', 'dbGrandSonSon', 'भतीजा', 'Bhatija'],
  ['me', 'dbGrandSonDau', 'भतीजी', 'Bhatiji'],
  ['me', 'dbGrandDauSon', 'भांजा', 'Bhanja'],
  ['me', 'dbGrandDauDau', 'भांजी', 'Bhanji'],

  // Through both the father and the mother: father's side first
  ['bMe', 'bUncle', 'चाचा · मामा', 'Chacha · Mama'],
  ['bMe', 'bUncleElder', 'ताऊ · मामा', 'Tau · Mama'],
  ['bMe', 'bUncleWife', 'चाची · मामी', 'Chachi · Mami'],
  ['bMe', 'bAunt', 'बुआ · मौसी', 'Bua · Mausi'],
  ['bMe', 'bAuntHusband', 'फूफा · मौसा', 'Fufa · Mausa'],
  ['bMe', 'bCousin', 'चचेरा भाई · ममेरा भाई', 'Chachera Bhai · Mamera Bhai'],
  ['bMe', 'bCousinDau', 'चचेरी बहन · ममेरी बहन', 'Chacheri Behen · Mameri Behen'],

  // A husband's parents' brothers and sisters, seen by the wife
  ['wife', 'dadBrElder', 'ताऊ ससुर', 'Tau Sasur'],
  ['wife', 'dadBrYoung', 'चाचा ससुर', 'Chacha Sasur'],
  ['wife', 'dadBrElderWife', 'ताई सास', 'Tai Saas'],
  ['wife', 'dadBrYoungWife', 'चाची सास', 'Chachi Saas'],
  ['wife', 'dadSis', 'बुआ सास', 'Bua Saas'],
  ['wife', 'dadSisHusband', 'फूफा ससुर', 'Fufa Sasur'],
  ['wife', 'mumBro', 'मामा ससुर', 'Mama Sasur'],
  ['wife', 'mumBroWife', 'मामी सास', 'Mami Saas'],
  ['wife', 'mumSis', 'मौसी सास', 'Mausi Saas'],
  ['wife', 'mumSisHusband', 'मौसा ससुर', 'Mausa Sasur'],

  // A wife's parents' brothers and sisters, seen by the husband
  ['me', 'wfBrElder', 'ताऊ ससुर', 'Tau Sasur'],
  ['me', 'wfBrYoungWife', 'चाची सास', 'Chachi Saas'],
  ['me', 'wfSis', 'बुआ सास', 'Bua Saas'],
  ['me', 'wmBro', 'मामा ससुर', 'Mama Sasur'],
  ['me', 'wmSis', 'मौसी सास', 'Mausi Saas'],
  ['me', 'wmSisHusband', 'मौसा ससुर', 'Mausa Sasur'],

  // The brothers and sisters of a son's wife or a daughter's husband
  ['me', 'sonWifeBro', 'बहू का भाई', 'Bahu ka Bhai'],
  ['me', 'sonWifeSis', 'बहू की बहन', 'Bahu ki Behen'],
  ['me', 'dhBro', 'दामाद का भाई', 'Damaad ka Bhai'],
  ['me', 'dhSis', 'दामाद की बहन', 'Damaad ki Behen'],

  // A grandchild's husband or wife
  ['me', 'grandSonWife', 'पोता बहू', 'Pota Bahu'],
  ['me', 'grandDauHusband', 'पोती दामाद', 'Poti Damaad'],
  ['me', 'dGrandSonWife', 'नाती बहू', 'Naati Bahu'],
  ['me', 'dGrandDauHusband', 'नातिन दामाद', 'Naatin Damaad'],

  // One regional choice: जीजा for any sister's husband, भाभी for any brother's wife
  ['me', 'elderSisHusband', 'जीजा', 'Jija'],
  ['me', 'youngSisHusband', 'जीजा', 'Jija'],
  ['me', 'elderBroWife', 'भाभी', 'Bhabhi'],
  ['me', 'youngBroWife', 'भाभी', 'Bhabhi'],

  // Names that already existed
  ['me', 'dadBrElder', 'ताऊ', 'Tau'],
  ['me', 'dadSis', 'बुआ', 'Bua'],
  ['me', 'mumBro', 'मामा', 'Mama'],
  ['me', 'mumSisHusband', 'मौसा', 'Mausa'],
  ['me', 'dada', 'दादा', 'Dada'],
];

describe('relation names for the longer chains', () => {
  it.each(CHAINS)('%s → %s is %s', (from, to, hi, roman) => {
    const k = kin(from, to);
    expect(k.named).toBe(true);
    expect(k.hi).toBe(hi);
    expect(k.roman).toBe(roman);
    expect(shortLabel(k, 'hi')).toBe(hi);
    // English shows the Indian word on its own, with no bracketed meaning.
    expect(shortLabel(k, 'en')).toBe(roman);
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
  it('writes every named relation as the Indian word alone, with no bracketed gloss', () => {
    let named = 0;
    for (const k of kinshipFrom(g, 'me').values()) {
      if (!k.steps.length || !k.named) continue;
      named++;
      const label = shortLabel(k, 'en');
      expect(label, k.to).toBe(k.roman);
      expect(label, k.to).toMatch(/^[A-Z][^()\n]*$/);
    }
    expect(named).toBeGreaterThan(50);
  });

  it('reads Mausera Bhai, not Mausera Bhai (mother’s sister’s son)', () => {
    expect(shortLabel(kin('me', 'mumSisSon'), 'en')).toBe('Mausera Bhai');
  });

  it('no longer reads as a bare Uncle, Aunt or Cousin', () => {
    for (const id of ['dadBrElder', 'dadSis', 'mumBro', 'mumSis', 'dbeSonSon', 'nbSon']) {
      expect(shortLabel(kin('me', id), 'en')).not.toMatch(/^(Uncle|Aunt|Cousin|Relative)$/);
    }
  });
});

describe('a chain with no name of its own', () => {
  it('still reads as a relative, and spells the chain out', () => {
    const k = kin('me', 'ggfBro');
    expect(k.named).toBe(false);
    expect(shortLabel(k, 'hi')).toBe('रिश्तेदार');
    expect(shortLabel(k, 'en')).toBe('Relative');
    expect(k.descEn).toBe('father’s father’s father’s brother');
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

  it('uses जीजा and never बहनोई, Behnoi or Jijaji', () => {
    expect(Object.values(TERMS).some((t) => t[0] === 'बहनोई' || t[1] === 'Behnoi' || t[1] === 'Jijaji')).toBe(false);
  });

  it('puts a mother’s brother’s children on the mama side, never as Door ke', () => {
    for (const side of ['M.B', 'M.B+', 'M.B-']) {
      expect(TERMS[`${side}.D`]?.[1]).toBe('Mameri Behen');
      expect(TERMS[`${side}.S`]?.[1]).toBe('Mamera Bhai');
      expect(TERMS[`${side}.W`]?.[1]).toBe('Mami');
    }
    for (const id of ['mumBroSon', 'mumBroDau', 'mumBroElderSon', 'mumBroYoungDau']) {
      expect(kin('me', id).roman).not.toMatch(/^Door/);
    }
  });
});

describe('names follow the side and the generation, not the length of the path', () => {
  it('gives the owner’s example on the mother’s side', () => {
    const words = (id: string) => englishWord(kin('me', id));
    expect(words('nanaBrUnknown')).toBe('Nana');
    expect(words('nbSon')).toBe('Mama');
    expect(words('nbSonWife')).toBe('Mami');
    expect(words('nbGrandSon')).toBe('Mamera Bhai');
    expect(words('nbGrandDau')).toBe('Mameri Behen');
    expect(words('nbGrandSonSon')).toBe('Bhatija');
    expect(words('nbGrandDauSon')).toBe('Bhanja');
  });

  it('gives the same shape on the father’s side', () => {
    const words = (id: string) => englishWord(kin('me', id));
    expect(words('dadaBrUnknown')).toBe('Dada');
    expect(words('dbSonYoung')).toBe('Chacha');
    expect(words('dbSonYoungWife')).toBe('Chachi');
    expect(words('dbGrandSon')).toBe('Chachera Bhai');
    expect(words('dbGrandDau')).toBe('Chacheri Behen');
    expect(words('dbGrandSonSon')).toBe('Bhatija');
    expect(words('dbGrandDauSon')).toBe('Bhanja');
  });

  it('puts both words on one line when the relative is on both sides, father’s first', () => {
    expect(shortLabel(kin('bMe', 'bUncle'), 'hi')).toBe('चाचा · मामा');
    expect(shortLabel(kin('bMe', 'bUncle'), 'en')).toBe('Chacha · Mama');
    expect(shortLabel(kin('bMe', 'bCousin'), 'en')).toBe('Chachera Bhai · Mamera Bhai');
  });

  it('has no word for distance anywhere in the table', () => {
    const all = JSON.stringify(TERMS);
    expect(all).not.toMatch(/Door|दूर|second cousin/);
    for (const k of kinshipFrom(g, 'me').values()) expect(k.roman).not.toMatch(/Door/);
  });
});
