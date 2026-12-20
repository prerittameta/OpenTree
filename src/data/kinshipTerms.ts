/**
 * Hindi relation names, keyed by the chain of steps from one person to another.
 *
 * Step codes: F father, M mother, B brother, Z sister, S son, D daughter,
 * H husband, W wife. A "+" after B or Z means that sibling is the elder of
 * the two, "-" the younger. A key without the mark covers both.
 *
 * Each entry is [Devanagari, Roman, English]. To add a language, copy this
 * file and translate the first two columns.
 */
export type Term = [hi: string, roman: string, en: string];

export const TERMS: Record<string, Term> = {
  F: ['पिता', 'Pita', 'father'],
  M: ['माँ', 'Maa', 'mother'],
  S: ['बेटा', 'Beta', 'son'],
  D: ['बेटी', 'Beti', 'daughter'],
  H: ['पति', 'Pati', 'husband'],
  W: ['पत्नी', 'Patni', 'wife'],

  B: ['भाई', 'Bhai', 'brother'],
  'B+': ['बड़े भैया', 'Bade Bhaiya', 'elder brother'],
  'B-': ['छोटा भाई', 'Chhota Bhai', 'younger brother'],
  Z: ['बहन', 'Behen', 'sister'],
  'Z+': ['दीदी', 'Didi', 'elder sister'],
  'Z-': ['छोटी बहन', 'Chhoti Behen', 'younger sister'],

  'F.F': ['दादा', 'Dada', 'paternal grandfather'],
  'F.M': ['दादी', 'Dadi', 'paternal grandmother'],
  'M.F': ['नाना', 'Nana', 'maternal grandfather'],
  'M.M': ['नानी', 'Nani', 'maternal grandmother'],
  'F.F.F': ['परदादा', 'Pardada', 'paternal great-grandfather'],
  'F.F.M': ['परदादी', 'Pardadi', 'paternal great-grandmother'],
  'M.F.F': ['परनाना', 'Parnana', 'maternal great-grandfather'],
  'M.F.M': ['परनानी', 'Parnani', 'maternal great-grandmother'],
  // A grandparent whose gender is not recorded, which an ancestor's spouse can be.
  'F.P': ['दादा / दादी', 'Dada / Dadi', 'paternal grandparent'],
  'M.P': ['नाना / नानी', 'Nana / Nani', 'maternal grandparent'],
  'F.F.P': ['परदादा / परदादी', 'Pardada / Pardadi', 'paternal great-grandparent'],
  'M.F.P': ['परनाना / परनानी', 'Parnana / Parnani', 'maternal great-grandparent'],

  // Tau or Chacha only when the two brothers' birth years say who is elder; otherwise Chacha.
  'F.B': ['चाचा', 'Chacha', 'father’s brother'],
  'F.B+': ['ताऊ', 'Tau', 'father’s elder brother'],
  'F.B-': ['चाचा', 'Chacha', 'father’s younger brother'],
  'F.B.W': ['चाची', 'Chachi', 'father’s brother’s wife'],
  'F.B+.W': ['ताई', 'Tai', 'father’s elder brother’s wife'],
  'F.B-.W': ['चाची', 'Chachi', 'father’s younger brother’s wife'],
  'F.Z': ['बुआ', 'Bua', 'father’s sister'],
  'F.Z.H': ['फूफा', 'Phupha', 'father’s sister’s husband'],
  'M.B': ['मामा', 'Mama', 'mother’s brother'],
  'M.B.W': ['मामी', 'Mami', 'mother’s brother’s wife'],
  'M.B+.W': ['मामी', 'Mami', 'mother’s elder brother’s wife'],
  'M.B-.W': ['मामी', 'Mami', 'mother’s younger brother’s wife'],
  'M.Z': ['मौसी', 'Mausi', 'mother’s sister'],
  'M.Z.H': ['मौसा', 'Mausa', 'mother’s sister’s husband'],

  'F.B.S': ['चचेरा भाई', 'Chachera Bhai', 'father’s brother’s son'],
  'F.B.D': ['चचेरी बहन', 'Chacheri Behen', 'father’s brother’s daughter'],
  'F.Z.S': ['फुफेरा भाई', 'Phuphera Bhai', 'father’s sister’s son'],
  'F.Z.D': ['फुफेरी बहन', 'Phupheri Behen', 'father’s sister’s daughter'],
  'M.B.S': ['ममेरा भाई', 'Mamera Bhai', 'mother’s brother’s son'],
  'M.B+.S': ['ममेरा भाई', 'Mamera Bhai', 'mother’s elder brother’s son'],
  'M.B-.S': ['ममेरा भाई', 'Mamera Bhai', 'mother’s younger brother’s son'],
  'M.B.D': ['ममेरी बहन', 'Mameri Behen', 'mother’s brother’s daughter'],
  'M.B+.D': ['ममेरी बहन', 'Mameri Behen', 'mother’s elder brother’s daughter'],
  'M.B-.D': ['ममेरी बहन', 'Mameri Behen', 'mother’s younger brother’s daughter'],
  'M.Z.S': ['मौसेरा भाई', 'Mausera Bhai', 'mother’s sister’s son'],
  'M.Z.D': ['मौसेरी बहन', 'Mauseri Behen', 'mother’s sister’s daughter'],

  'B.W': ['भाभी', 'Bhabhi', 'brother’s wife'],
  'Z.H': ['जीजा', 'Jija', 'sister’s husband'],
  'B.S': ['भतीजा', 'Bhatija', 'brother’s son'],
  'B.D': ['भतीजी', 'Bhatiji', 'brother’s daughter'],
  'Z.S': ['भांजा', 'Bhanja', 'sister’s son'],
  'Z.D': ['भांजी', 'Bhanji', 'sister’s daughter'],

  'S.W': ['बहू', 'Bahu', 'son’s wife'],
  'D.H': ['दामाद', 'Damaad', 'daughter’s husband'],
  'S.S': ['पोता', 'Pota', 'son’s son'],
  'S.D': ['पोती', 'Poti', 'son’s daughter'],
  'D.S': ['नाती', 'Naati', 'daughter’s son'],
  'D.D': ['नातिन', 'Naatin', 'daughter’s daughter'],
  'S.S.S': ['परपोता', 'Parpota', 'son’s son’s son'],
  'S.S.D': ['परपोती', 'Parpoti', 'son’s son’s daughter'],

  'H.F': ['ससुर', 'Sasur', 'father-in-law'],
  'W.F': ['ससुर', 'Sasur', 'father-in-law'],
  'H.M': ['सास', 'Saas', 'mother-in-law'],
  'W.M': ['सास', 'Saas', 'mother-in-law'],

  'W.B': ['साला', 'Saala', 'wife’s brother'],
  'W.B.W': ['सलहज', 'Salhaj', 'wife’s brother’s wife'],
  'W.Z': ['साली', 'Saali', 'wife’s sister'],
  'W.Z.H': ['साढ़ू', 'Saadhu', 'wife’s sister’s husband'],

  'H.B': ['जेठ / देवर', 'Jeth / Devar', 'husband’s brother'],
  'H.B+': ['जेठ', 'Jeth', 'husband’s elder brother'],
  'H.B-': ['देवर', 'Devar', 'husband’s younger brother'],
  'H.B.W': ['जेठानी / देवरानी', 'Jethani / Devrani', 'husband’s brother’s wife'],
  'H.B+.W': ['जेठानी', 'Jethani', 'husband’s elder brother’s wife'],
  'H.B-.W': ['देवरानी', 'Devrani', 'husband’s younger brother’s wife'],
  'H.Z': ['ननद', 'Nanad', 'husband’s sister'],
  'H.Z.H': ['ननदोई', 'Nandoi', 'husband’s sister’s husband'],
  'H.B.S': ['भतीजा', 'Bhatija', 'husband’s brother’s son'],
  'H.B.D': ['भतीजी', 'Bhatiji', 'husband’s brother’s daughter'],
  'H.Z.S': ['भांजा', 'Bhanja', 'husband’s sister’s son'],
  'H.Z.D': ['भांजी', 'Bhanji', 'husband’s sister’s daughter'],

  'S.W.F': ['समधी', 'Samdhi', 'child’s father-in-law'],
  'D.H.F': ['समधी', 'Samdhi', 'child’s father-in-law'],
  'S.W.M': ['समधन', 'Samdhan', 'child’s mother-in-law'],
  'D.H.M': ['समधन', 'Samdhan', 'child’s mother-in-law'],

  // A brother or sister who shares one parent, when the other parent of each is in the tree.
  HB: ['सौतेला भाई', 'Sautela Bhai', 'half-brother'],
  HZ: ['सौतेली बहन', 'Sauteli Behen', 'half-sister'],
  // A brother or sister only through a step-parent, not through a shared parent.
  SB: ['स्टेप भाई', 'Step Bhai', 'step-brother'],
  SZ: ['स्टेप बहन', 'Step Behen', 'step-sister'],
  // A step-parent who is not married to a parent.
  SF: ['सौतेले पिता', 'Sautele Pita', 'step-father'],
  SM: ['सौतेली माँ', 'Sauteli Maa', 'step-mother'],
  SS: ['सौतेला बेटा', 'Sautela Beta', 'stepson'],
  SD: ['सौतेली बेटी', 'Sauteli Beti', 'stepdaughter'],

  'F.W': ['सौतेली माँ', 'Sauteli Maa', 'stepmother'],
  'M.H': ['सौतेले पिता', 'Sautele Pita', 'stepfather'],
  'H.S': ['सौतेला बेटा', 'Sautela Beta', 'stepson'],
  'W.S': ['सौतेला बेटा', 'Sautela Beta', 'stepson'],
  'H.D': ['सौतेली बेटी', 'Sauteli Beti', 'stepdaughter'],
  'W.D': ['सौतेली बेटी', 'Sauteli Beti', 'stepdaughter'],
};

// A cousin's spouse and children take the same names as a sibling's.
for (const side of ['F.B', 'F.Z', 'M.B', 'M.Z']) {
  TERMS[`${side}.S.W`] = ['भाभी', 'Bhabhi', 'cousin’s wife'];
  TERMS[`${side}.D.H`] = ['जीजा', 'Jija', 'cousin’s husband'];
  TERMS[`${side}.S.S`] = ['भतीजा', 'Bhatija', 'cousin’s son'];
  TERMS[`${side}.S.D`] = ['भतीजी', 'Bhatiji', 'cousin’s daughter'];
  TERMS[`${side}.D.S`] = ['भांजा', 'Bhanja', 'cousin’s son'];
  TERMS[`${side}.D.D`] = ['भांजी', 'Bhanji', 'cousin’s daughter'];
}

// And a parent's cousin takes the same name as a parent's sibling.
for (const side of ['F.B', 'F.Z', 'M.B', 'M.Z']) {
  TERMS[`F.${side}.S`] = ['चाचा', 'Chacha', 'father’s cousin'];
  TERMS[`F.${side}.D`] = ['बुआ', 'Bua', 'father’s cousin'];
  TERMS[`M.${side}.S`] = ['मामा', 'Mama', 'mother’s cousin'];
  TERMS[`M.${side}.D`] = ['मौसी', 'Mausi', 'mother’s cousin'];
}

// A husband's or wife's cousin takes the same name as their sibling.
for (const side of ['F.B', 'F.Z', 'M.B', 'M.Z']) {
  TERMS[`H.${side}.S`] = ['जेठ / देवर', 'Jeth / Devar', 'husband’s cousin'];
  TERMS[`H.${side}.D`] = ['ननद', 'Nanad', 'husband’s cousin'];
  TERMS[`W.${side}.S`] = ['साला', 'Saala', 'wife’s cousin'];
  TERMS[`W.${side}.D`] = ['साली', 'Saali', 'wife’s cousin'];
}

const add = (terms: Record<string, Term>) => Object.assign(TERMS, terms);

/**
 * Names for the chains below follow one regional choice: जीजा for a sister's husband (never
 * बहनोई) and भाभी for a brother's wife. Where no single word is used everywhere, the entry is
 * the plain Hindi chain ("दादी के भाई"), which still counts as a name, rather than a made-up
 * headline word.
 */

// A grandparent's brothers and sisters, and their husbands and wives.
const GRANDPARENTS: [code: string, hi: string, roman: string, en: string][] = [
  ['F.F', 'दादा', 'Dada', 'father’s father'],
  ['F.M', 'दादी', 'Dadi', 'father’s mother'],
  ['M.F', 'नाना', 'Nana', 'mother’s father'],
  ['M.M', 'नानी', 'Nani', 'mother’s mother'],
];
for (const [code, hi, roman, en] of GRANDPARENTS) {
  TERMS[`${code}.B`] = [`${hi} के भाई`, `${roman} ke Bhai`, `${en}’s brother`];
  TERMS[`${code}.B.W`] = [`${hi} के भाई की पत्नी`, `${roman} ke Bhai ki Patni`, `${en}’s brother’s wife`];
  TERMS[`${code}.Z`] = [`${hi} की बहन`, `${roman} ki Behen`, `${en}’s sister`];
  TERMS[`${code}.Z.H`] = [`${hi} की बहन के पति`, `${roman} ki Behen ke Pati`, `${en}’s sister’s husband`];
}
// Dada's and Nana's brothers are told apart by age, as a father's brothers are.
add({
  'F.F.B+': ['बड़े दादा', 'Bade Dada', 'father’s father’s elder brother'],
  'F.F.B-': ['छोटे दादा', 'Chhote Dada', 'father’s father’s younger brother'],
  'F.F.B+.W': ['बड़ी दादी', 'Badi Dadi', 'father’s father’s elder brother’s wife'],
  'F.F.B-.W': ['छोटी दादी', 'Chhoti Dadi', 'father’s father’s younger brother’s wife'],
  'F.F.Z': ['बुआ दादी', 'Bua Dadi', 'father’s father’s sister'],
  'F.F.Z.H': ['फूफा दादा', 'Phupha Dada', 'father’s father’s sister’s husband'],
  // Nana's brother is Nana, and his wife Nani, unless the birth years tell elder from younger.
  'M.F.B': ['नाना', 'Nana', 'mother’s father’s brother'],
  'M.F.B.W': ['नानी', 'Nani', 'mother’s father’s brother’s wife'],
  'M.F.B+': ['बड़े नाना', 'Bade Nana', 'mother’s father’s elder brother'],
  'M.F.B-': ['छोटे नाना', 'Chhote Nana', 'mother’s father’s younger brother'],
  'M.F.B+.W': ['बड़ी नानी', 'Badi Nani', 'mother’s father’s elder brother’s wife'],
  'M.F.B-.W': ['छोटी नानी', 'Chhoti Nani', 'mother’s father’s younger brother’s wife'],
});

// A second cousin: a grandparent's brother's or sister's grandchild.
for (const [code] of GRANDPARENTS) {
  for (const sibling of ['B', 'Z']) {
    for (const middle of ['S', 'D']) {
      TERMS[`${code}.${sibling}.${middle}.S`] = ['दूर के भाई', 'Door ke Bhai', 'second cousin'];
      TERMS[`${code}.${sibling}.${middle}.D`] = ['दूर की बहन', 'Door ki Behen', 'second cousin'];
    }
  }
}

// A husband's or wife's parent's brothers and sisters, and their husbands and wives.
for (const [spouse, whose] of [['H', 'husband’s'], ['W', 'wife’s']]) {
  add({
    [`${spouse}.F.B+`]: ['ताऊ ससुर', 'Tau Sasur', `${whose} father’s elder brother`],
    [`${spouse}.F.B-`]: ['चाचा ससुर', 'Chacha Sasur', `${whose} father’s younger brother`],
    [`${spouse}.F.B`]: ['चाचा ससुर', 'Chacha Sasur', `${whose} father’s brother`],
    [`${spouse}.F.B+.W`]: ['ताई सास', 'Tai Saas', `${whose} father’s elder brother’s wife`],
    [`${spouse}.F.B-.W`]: ['चाची सास', 'Chachi Saas', `${whose} father’s younger brother’s wife`],
    [`${spouse}.F.B.W`]: ['चाची सास', 'Chachi Saas', `${whose} father’s brother’s wife`],
    [`${spouse}.F.Z`]: ['बुआ सास', 'Bua Saas', `${whose} father’s sister`],
    [`${spouse}.F.Z.H`]: ['फूफा ससुर', 'Phupha Sasur', `${whose} father’s sister’s husband`],
    [`${spouse}.M.B`]: ['मामा ससुर', 'Mama Sasur', `${whose} mother’s brother`],
    [`${spouse}.M.B.W`]: ['मामी सास', 'Mami Saas', `${whose} mother’s brother’s wife`],
    [`${spouse}.M.Z`]: ['मौसी सास', 'Mausi Saas', `${whose} mother’s sister`],
    [`${spouse}.M.Z.H`]: ['मौसा ससुर', 'Mausa Sasur', `${whose} mother’s sister’s husband`],
  });
}

// The brother or sister of a son's wife or a daughter's husband.
add({
  'S.W.B': ['बहू का भाई', 'Bahu ka Bhai', 'son’s wife’s brother'],
  'S.W.Z': ['बहू की बहन', 'Bahu ki Behen', 'son’s wife’s sister'],
  'D.H.B': ['दामाद का भाई', 'Damaad ka Bhai', 'daughter’s husband’s brother'],
  'D.H.Z': ['दामाद की बहन', 'Damaad ki Behen', 'daughter’s husband’s sister'],
  // A grandchild's husband or wife.
  'S.S.W': ['पोता बहू', 'Pota Bahu', 'son’s son’s wife'],
  'S.D.H': ['पोती दामाद', 'Poti Damaad', 'son’s daughter’s husband'],
  'D.S.W': ['नाती बहू', 'Naati Bahu', 'daughter’s son’s wife'],
  'D.D.H': ['नातिन दामाद', 'Naatin Damaad', 'daughter’s daughter’s husband'],
});

interface Word {
  en: string;
  hi: string;
  /** Form used before के/की/का. */
  oblique: string;
  feminine: boolean;
  /** Takes the respectful के rather than का. */
  honorific: boolean;
}

/** Single steps, used to spell out a relation that has no name of its own. */
export const WORDS: Record<string, Word> = {
  F: { en: 'father', hi: 'पिता', oblique: 'पिता', feminine: false, honorific: true },
  M: { en: 'mother', hi: 'माँ', oblique: 'माँ', feminine: true, honorific: false },
  P: { en: 'parent', hi: 'अभिभावक', oblique: 'अभिभावक', feminine: false, honorific: true },
  B: { en: 'brother', hi: 'भाई', oblique: 'भाई', feminine: false, honorific: true },
  Z: { en: 'sister', hi: 'बहन', oblique: 'बहन', feminine: true, honorific: false },
  G: { en: 'sibling', hi: 'सहोदर', oblique: 'सहोदर', feminine: false, honorific: true },
  S: { en: 'son', hi: 'बेटा', oblique: 'बेटे', feminine: false, honorific: false },
  D: { en: 'daughter', hi: 'बेटी', oblique: 'बेटी', feminine: true, honorific: false },
  C: { en: 'child', hi: 'संतान', oblique: 'संतान', feminine: true, honorific: false },
  H: { en: 'husband', hi: 'पति', oblique: 'पति', feminine: false, honorific: true },
  HB: { en: 'half-brother', hi: 'सौतेला भाई', oblique: 'सौतेले भाई', feminine: false, honorific: true },
  HZ: { en: 'half-sister', hi: 'सौतेली बहन', oblique: 'सौतेली बहन', feminine: true, honorific: false },
  SB: { en: 'step-brother', hi: 'स्टेप भाई', oblique: 'स्टेप भाई', feminine: false, honorific: true },
  SZ: { en: 'step-sister', hi: 'स्टेप बहन', oblique: 'स्टेप बहन', feminine: true, honorific: false },
  SF: { en: 'step-father', hi: 'सौतेले पिता', oblique: 'सौतेले पिता', feminine: false, honorific: true },
  SM: { en: 'step-mother', hi: 'सौतेली माँ', oblique: 'सौतेली माँ', feminine: true, honorific: false },
  SS: { en: 'stepson', hi: 'सौतेला बेटा', oblique: 'सौतेले बेटे', feminine: false, honorific: false },
  SD: { en: 'stepdaughter', hi: 'सौतेली बेटी', oblique: 'सौतेली बेटी', feminine: true, honorific: false },
  W: { en: 'wife', hi: 'पत्नी', oblique: 'पत्नी', feminine: true, honorific: false },
  E: { en: 'spouse', hi: 'जीवनसाथी', oblique: 'जीवनसाथी', feminine: false, honorific: true },
};
