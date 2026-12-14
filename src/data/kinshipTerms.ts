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

  'F.F': ['दादा', 'Dada', 'grandfather'],
  'F.M': ['दादी', 'Dadi', 'grandmother'],
  'M.F': ['नाना', 'Nana', 'grandfather'],
  'M.M': ['नानी', 'Nani', 'grandmother'],
  'F.F.F': ['परदादा', 'Pardada', 'great-grandfather'],
  'F.F.M': ['परदादी', 'Pardadi', 'great-grandmother'],
  'M.F.F': ['परनाना', 'Parnana', 'great-grandfather'],
  'M.F.M': ['परनानी', 'Parnani', 'great-grandmother'],
  // A grandparent whose gender is not recorded, which an ancestor's spouse can be.
  'F.P': ['दादा / दादी', 'Dada / Dadi', 'grandparent'],
  'M.P': ['नाना / नानी', 'Nana / Nani', 'grandparent'],
  'F.F.P': ['परदादा / परदादी', 'Pardada / Pardadi', 'great-grandparent'],
  'M.F.P': ['परनाना / परनानी', 'Parnana / Parnani', 'great-grandparent'],

  'F.B': ['ताऊ / चाचा', 'Tau / Chacha', 'uncle'],
  'F.B+': ['ताऊ', 'Tau', 'uncle'],
  'F.B-': ['चाचा', 'Chacha', 'uncle'],
  'F.B.W': ['ताई / चाची', 'Tai / Chachi', 'aunt'],
  'F.B+.W': ['ताई', 'Tai', 'aunt'],
  'F.B-.W': ['चाची', 'Chachi', 'aunt'],
  'F.Z': ['बुआ', 'Bua', 'aunt'],
  'F.Z.H': ['फूफा', 'Phupha', 'uncle'],
  'M.B': ['मामा', 'Mama', 'uncle'],
  'M.B.W': ['मामी', 'Mami', 'aunt'],
  'M.Z': ['मौसी', 'Mausi', 'aunt'],
  'M.Z.H': ['मौसा', 'Mausa', 'uncle'],

  'F.B.S': ['चचेरा भाई', 'Chachera Bhai', 'cousin'],
  'F.B.D': ['चचेरी बहन', 'Chacheri Behen', 'cousin'],
  'F.Z.S': ['फुफेरा भाई', 'Phuphera Bhai', 'cousin'],
  'F.Z.D': ['फुफेरी बहन', 'Phupheri Behen', 'cousin'],
  'M.B.S': ['ममेरा भाई', 'Mamera Bhai', 'cousin'],
  'M.B.D': ['ममेरी बहन', 'Mameri Behen', 'cousin'],
  'M.Z.S': ['मौसेरा भाई', 'Mausera Bhai', 'cousin'],
  'M.Z.D': ['मौसेरी बहन', 'Mauseri Behen', 'cousin'],

  'B.W': ['भाभी', 'Bhabhi', 'sister-in-law'],
  'Z.H': ['जीजा', 'Jija', 'brother-in-law'],
  'Z-.H': ['बहनोई', 'Behnoi', 'brother-in-law'],
  'B.S': ['भतीजा', 'Bhatija', 'nephew'],
  'B.D': ['भतीजी', 'Bhatiji', 'niece'],
  'Z.S': ['भांजा', 'Bhanja', 'nephew'],
  'Z.D': ['भांजी', 'Bhanji', 'niece'],

  'S.W': ['बहू', 'Bahu', 'daughter-in-law'],
  'D.H': ['दामाद', 'Damaad', 'son-in-law'],
  'S.S': ['पोता', 'Pota', 'grandson'],
  'S.D': ['पोती', 'Poti', 'granddaughter'],
  'D.S': ['नाती', 'Naati', 'grandson'],
  'D.D': ['नातिन', 'Naatin', 'granddaughter'],
  'S.S.S': ['परपोता', 'Parpota', 'great-grandson'],
  'S.S.D': ['परपोती', 'Parpoti', 'great-granddaughter'],

  'H.F': ['ससुर', 'Sasur', 'father-in-law'],
  'W.F': ['ससुर', 'Sasur', 'father-in-law'],
  'H.M': ['सास', 'Saas', 'mother-in-law'],
  'W.M': ['सास', 'Saas', 'mother-in-law'],

  'W.B': ['साला', 'Saala', 'brother-in-law'],
  'W.B.W': ['सलहज', 'Salhaj', 'sister-in-law'],
  'W.Z': ['साली', 'Saali', 'sister-in-law'],
  'W.Z.H': ['साढ़ू', 'Saadhu', 'brother-in-law'],

  'H.B': ['जेठ / देवर', 'Jeth / Devar', 'brother-in-law'],
  'H.B+': ['जेठ', 'Jeth', 'brother-in-law'],
  'H.B-': ['देवर', 'Devar', 'brother-in-law'],
  'H.B.W': ['जेठानी / देवरानी', 'Jethani / Devrani', 'sister-in-law'],
  'H.B+.W': ['जेठानी', 'Jethani', 'sister-in-law'],
  'H.B-.W': ['देवरानी', 'Devrani', 'sister-in-law'],
  'H.Z': ['ननद', 'Nanad', 'sister-in-law'],
  'H.Z.H': ['ननदोई', 'Nandoi', 'brother-in-law'],
  'H.B.S': ['भतीजा', 'Bhatija', 'nephew'],
  'H.B.D': ['भतीजी', 'Bhatiji', 'niece'],
  'H.Z.S': ['भांजा', 'Bhanja', 'nephew'],
  'H.Z.D': ['भांजी', 'Bhanji', 'niece'],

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
  TERMS[`${side}.S.S`] = ['भतीजा', 'Bhatija', 'nephew'];
  TERMS[`${side}.S.D`] = ['भतीजी', 'Bhatiji', 'niece'];
  TERMS[`${side}.D.S`] = ['भांजा', 'Bhanja', 'nephew'];
  TERMS[`${side}.D.D`] = ['भांजी', 'Bhanji', 'niece'];
}

// And a parent's cousin takes the same name as a parent's sibling.
for (const side of ['F.B', 'F.Z', 'M.B', 'M.Z']) {
  TERMS[`F.${side}.S`] = ['ताऊ / चाचा', 'Tau / Chacha', 'uncle'];
  TERMS[`F.${side}.D`] = ['बुआ', 'Bua', 'aunt'];
  TERMS[`M.${side}.S`] = ['मामा', 'Mama', 'uncle'];
  TERMS[`M.${side}.D`] = ['मौसी', 'Mausi', 'aunt'];
}

// A husband's or wife's cousin takes the same name as their sibling.
for (const side of ['F.B', 'F.Z', 'M.B', 'M.Z']) {
  TERMS[`H.${side}.S`] = ['जेठ / देवर', 'Jeth / Devar', 'brother-in-law'];
  TERMS[`H.${side}.D`] = ['ननद', 'Nanad', 'sister-in-law'];
  TERMS[`W.${side}.S`] = ['साला', 'Saala', 'brother-in-law'];
  TERMS[`W.${side}.D`] = ['साली', 'Saali', 'sister-in-law'];
}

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
