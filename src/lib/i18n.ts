/**
 * The app's own words, in Hindi and English. A person's name, gotra, nakshatra,
 * place of birth and notes are never looked up here.
 *
 * Every key has both languages. src/lib/i18n.test.ts fails when one side is missing.
 */
import { createContext, createElement, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import type { Lang } from '../types';

export const LANG_KEY = 'open-tree:lang';

export type Copy = { hi: string; en: string };

/** Both languages are required. An empty side is still a gap the test catches. */
export function copy<const T extends Record<string, Copy>>(table: T): T {
  return table;
}

export const UI = copy({
  signIn: { hi: 'साइन इन', en: 'Sign in' },
  light: { hi: 'हल्का', en: 'Light' },
  dark: { hi: 'गहरा', en: 'Dark' },
  match: { hi: 'डिवाइस के अनुसार', en: 'Match the device' },
  close: { hi: 'बंद करें', en: 'Close' },
  language: { hi: 'भाषा', en: 'Language' },
  theme: { hi: 'रूप', en: 'Theme' },
  accountAndTheme: { hi: 'खाता और रूप', en: 'Account and theme' },
  opening: { hi: 'Open Tree खुल रहा है…', en: 'Opening Open Tree…' },
  goHome: { hi: 'अपने घर जाएँ', en: 'Go to your home' },
  goStart: { hi: 'Open Tree पर जाएँ', en: 'Go to Open Tree' },
  pageUnavailable: { hi: 'यह पन्ना उपलब्ध नहीं है', en: 'This page is not available' },
  treeUnavailable: { hi: 'यह वृक्ष उपलब्ध नहीं है', en: 'This tree is not available' },
  unavailableBody: { hi: 'यह हो सकता है कि यह हो ही नहीं, या यह आपके खोलने का न हो।', en: 'It may not exist, or it may not be one you can open.' },
  landingTag: { hi: 'अपना परिवार, अपनी शर्तों पर', en: 'Your family, on your terms' },
  landingTitle: { hi: 'एक परिवार वृक्ष जो उन नामों को जानता है जिनसे आप पुकारते हैं।', en: 'A family tree that knows the names you use.' },
  landingLede: {
    hi: 'Open Tree भारतीय परिवारों के लिए है। यह याद रखता है कि कौन किसका क्या लगता है, और हर व्यक्ति तय करता है कि उसकी जानकारी कौन देखे।',
    en: 'Open Tree is for Indian families. It remembers how everyone is related, and lets each person decide who sees their details.',
  },
  landingUncle: { hi: 'मामा से भतीजे तक, दोनों ओर से नाम।', en: 'From maternal uncle to nephew, named both ways.' },
  landingGarland: { hi: 'जो बीत गए, उनकी माला।', en: 'A marigold garland for those who have passed.' },
  forIndian: { hi: 'भारतीय परिवारों के लिए', en: 'For Indian families' },
  forIndianBody: {
    hi: 'गोत्र, कुल, और रिश्ता एक ही जगह, जैसे परिवार कहता है। गेंदे की माला उन रिश्तेदारों पर है जो गुज़र चुके हैं।',
    en: 'Gotra, kul, and the relation the way the family says it. A marigold garland marks relatives who have passed away.',
  },
  privacyTitle: { hi: 'निजता आपके हाथ', en: 'Privacy you control' },
  privacyBody: {
    hi: 'जानकारी के हर समूह का अपना दायरा है। सर्वर ब्राउज़र को वही भेजता है जो उस व्यक्ति को देखने की अनुमति है।',
    en: 'Each group of details has its own audience. The server sends a browser only what that person may see.',
  },
  linkTitle: { hi: 'जुड़ते परिवार', en: 'Families that link' },
  linkBody: { hi: 'दो परिवार विवाह पर मिल सकते हैं। हर पक्ष अपनी अनुमतियाँ रखता है।', en: 'Two families can meet at a marriage. Each side keeps its own permissions.' },
  openTitle: { hi: 'खुला स्रोत', en: 'Open source' },
  openBody: { hi: 'उपयोग मुफ़्त है, विज्ञापन नहीं। कोड पढ़ सकते हैं, या अपनी प्रति चला सकते हैं।', en: 'Free to use, with no advertising. You can read the code or run your own copy.' },
  about: { hi: 'परिचय', en: 'About' },
  privacyLink: { hi: 'निजता', en: 'Privacy' },
  terms: { hi: 'नियम', en: 'Terms' },
  sampleLabel: { hi: 'शर्मा और मिश्रा परिवार का चित्र, तीन पीढ़ियाँ', en: 'A drawn Sharma and Mishra family of three generations' },
  wife: { hi: 'पत्नी', en: 'Wife' },
  signInTitle: { hi: 'अपने परिवार वृक्ष में साइन इन करें', en: 'Sign in to your family tree' },
  signInLede: { hi: 'Google खाता इस्तेमाल करें, या ईमेल पर लिंक मँगवाएँ। याद रखने को कोई पासवर्ड नहीं।', en: 'Use your Google account, or get a link by email. There is no password to remember.' },
  openingGoogle: { hi: 'Google खुल रहा है…', en: 'Opening Google…' },
  continueGoogle: { hi: 'Google से आगे बढ़ें', en: 'Continue with Google' },
  or: { hi: 'या', en: 'or' },
  email: { hi: 'ईमेल', en: 'Email' },
  sendLink: { hi: 'लिंक भेजें', en: 'Send me a link' },
  sendHint: { hi: 'हम आपको एक लिंक भेजेंगे। साइन इन करने के लिए उसे इसी ब्राउज़र में खोलें।', en: 'We will send you a link. Open the link in this browser to sign in.' },
  invitedHint: { hi: 'किसी रिश्तेदार ने बुलाया है? पहले साइन इन करें, फिर अपना कोड लिखें।', en: 'Invited by a relative? Sign in first, then enter your code.' },
  onlyPeople: { hi: 'साइन इन के बाद वही देखते हैं जो पहले से किसी परिवार वृक्ष में हैं, या जो एक नया शुरू करते हैं।', en: 'Only people who are already in a family tree here, or who start one, see anything after signing in.' },
  sending: { hi: 'भेजा जा रहा है…', en: 'Sending…' },
  allTrees: { hi: 'सभी वृक्ष', en: 'All trees' },
  findRelative: { hi: 'रिश्तेदार खोजें', en: 'Find a relative' },
  nobodyByName: { hi: 'इस वृक्ष में इस नाम का कोई नहीं।', en: 'Nobody by that name in this tree.' },
  howRelated: { hi: 'दो लोग कैसे संबंधी हैं?', en: 'How are two people related?' },
  relatedShort: { hi: 'संबंध?', en: 'Related?' },
  you: { hi: 'आप', en: 'You' },
  seeTreeAs: { hi: 'वृक्ष इस रूप में देखें', en: 'See the tree as' },
  seeTreeNote: {
    hi: 'हर रिश्तेदार वही देखता है जो दूसरों ने उसके साथ साझा किया है। किसी को चुनकर देखें कि उसे क्या दिखेगा। यह यहीं बनता है, वृक्ष के उस हिस्से से जो आप देख सकते हैं।',
    en: 'Each relative sees only what others have shared with them. Pick someone for a preview of what they would see. It is worked out here, from the part of the tree that you can see.',
  },
  typeName: { hi: 'नाम लिखें', en: 'Type a name' },
  filterPeople: { hi: 'लोग छानें', en: 'Filter people' },
  more: { hi: 'और', en: 'More' },
  family: { hi: 'परिवार', en: 'Family' },
  requests: { hi: 'अनुरोध', en: 'Requests' },
  waitingAnswer: { hi: 'आपके उत्तर की प्रतीक्षा', en: 'Waiting for your answer' },
  requestsNote: { hi: 'जो आप उत्तर देते हैं और जो आपने भेजे', en: 'Ones you answer and ones you sent' },
  invitations: { hi: 'निमंत्रण', en: 'Invitations' },
  familyAdmins: { hi: 'परिवार व्यवस्थापक', en: 'Family admins' },
  peopleRemoved: { hi: 'जिन्हें आपने हटाया', en: 'People you removed' },
  yourTree: { hi: 'आपका वृक्ष', en: 'Your tree' },
  saveCopy: { hi: 'इस डिवाइस पर प्रति सहेजें', en: 'Save a copy to this device' },
  copyNote: { hi: 'प्रति में वृक्ष का वही हिस्सा है जो आप देख सकते हैं।', en: 'The copy holds the part of the tree you can see.' },
  keptNote: {
    hi: 'इस ब्राउज़र में साइन इन से पहले का एक वृक्ष अभी भी है। जब तक आप उसे हटाते नहीं, इस ब्राउज़र का कोई भी उपयोगकर्ता उसे पढ़ सकता है।',
    en: 'This browser still holds a tree from before signing in was needed. It stays here, readable by anyone who uses this browser, until you remove it.',
  },
  saveKept: { hi: 'उस वृक्ष को इस डिवाइस पर सहेजें', en: 'Save that tree to this device' },
  removeKept: { hi: 'उस वृक्ष को इस ब्राउज़र से हटाएँ', en: 'Remove that tree from this browser' },
  yourAccount: { hi: 'आपका खाता', en: 'Your account' },
  signOut: { hi: 'साइन आउट', en: 'Sign out' },
  livingGroves: { hi: 'जीवित कुंज', en: 'Living groves' },
  groveLede: {
    hi: 'किसी कुंज पर टैप करें: आपकी भूमिका, जो लोग आप देख सकते हैं, और अंदर का द्वार। जुड़ा वृक्ष अपनी अनुमतियाँ रखता है।',
    en: 'Tap a grove for your role, the people you can see, and the door in. A linked tree keeps its own permissions.',
  },
  reading: { hi: 'सर्वर से पढ़ा जा रहा है…', en: 'Reading from the server…' },
  role: { hi: 'भूमिका', en: 'Role' },
  size: { hi: 'आकार', en: 'Size' },
  admins: { hi: 'व्यवस्थापक', en: 'Admins' },
  yourPlace: { hi: 'आपकी जगह', en: 'Your place' },
  howJoined: { hi: 'कैसे जुड़ा', en: 'How it joined' },
  recentChanges: { hi: 'हाल के बदलाव', en: 'Recent changes' },
  show: { hi: 'दिखाएँ', en: 'Show' },
  tree: { hi: 'वृक्ष', en: 'Tree' },
  allTreesFilter: { hi: 'सभी वृक्ष', en: 'All trees' },
  nothingHere: { hi: 'अभी यहाँ कुछ नहीं। बदलाव, अनुरोध और निमंत्रण अपनी तारीख के साथ दिखेंगे।', en: 'Nothing here yet. Changes, requests and invitations will show with their dates.' },
  yourDesk: { hi: 'आपकी मेज़', en: 'Your desk' },
  deskLede: { hi: 'अनुरोध तब तक यहीं रहते हैं जब तक आप उत्तर न दें। आपके बनाए निमंत्रण बिना कोड के सूची में हैं।', en: 'Requests wait here until you answer. Invitations you made are listed without their codes.' },
  accept: { hi: 'स्वीकार', en: 'Accept' },
  decline: { hi: 'अस्वीकार', en: 'Decline' },
  waitingForAnswer: { hi: 'उत्तर की प्रतीक्षा।', en: 'Waiting for an answer.' },
  withdraw: { hi: 'वापस लें', en: 'Withdraw' },
  openInvitation: { hi: 'खुला निमंत्रण', en: 'Open invitation' },
  nothingWaiting: { hi: 'आप पर कुछ प्रतीक्षा नहीं कर रहा।', en: 'Nothing is waiting on you.' },
  treesTab: { hi: 'वृक्ष', en: 'Trees' },
  deskTab: { hi: 'मेज़', en: 'Desk' },
  partner: { hi: 'साथी', en: 'Partner' },
  noLonger: { hi: 'अब साथ नहीं', en: 'No longer together' },
  privateProfile: { hi: 'निजी प्रोफ़ाइल', en: 'Private profile' },
  zoomOut: { hi: 'छोटा करें', en: 'Zoom out' },
  zoomIn: { hi: 'बड़ा करें', en: 'Zoom in' },
  fit: { hi: 'पूरा वृक्ष', en: 'Fit the tree' },
  tapFirst: { hi: 'पहले व्यक्ति पर टैप करें।', en: 'Tap the first person.' },
  stopComparing: { hi: 'तुलना रोकें', en: 'Stop comparing' },
  howTwo: { hi: 'दो लोग कैसे संबंधी हैं', en: 'How two people are related' },
  relative: { hi: 'रिश्तेदार', en: 'Relative' },
  lastChange: { hi: 'अंतिम बदलाव', en: 'Last change' },
  noChanges: { hi: 'अभी कोई बदलाव दर्ज नहीं', en: 'No changes recorded yet' },
  showMore: { hi: 'और दिखाएँ', en: 'Show more' },
  filterAll: { hi: 'सब', en: 'All' },
  filterDetails: { hi: 'जानकारी', en: 'Details' },
  filterPeopleKind: { hi: 'लोग', en: 'People' },
  filterCouples: { hi: 'जोड़े', en: 'Couples' },
  filterAdmins: { hi: 'व्यवस्थापक', en: 'Admins' },
  filterRequests: { hi: 'अनुरोध', en: 'Requests' },
  added: { hi: 'जुड़े', en: 'Added' },
  details: { hi: 'जानकारी', en: 'Details' },
  couple: { hi: 'जोड़ा', en: 'Couple' },
  admin: { hi: 'व्यवस्थापक', en: 'Admin' },
  removed: { hi: 'हटाया', en: 'Removed' },
  broughtBack: { hi: 'वापस', en: 'Brought back' },
  groupIdentity: { hi: 'नाम और फ़ोटो', en: 'Name and photo' },
  groupAbout: { hi: 'परिचय', en: 'About' },
  groupHeritage: { hi: 'जड़ें', en: 'Roots' },
  groupBirthday: { hi: 'जन्मदिन', en: 'Birthday' },
  groupPersonal: { hi: 'आयु और रक्त समूह', en: 'Age and blood group' },
  groupContact: { hi: 'संपर्क', en: 'Contact and social' },
  roleAdmin: { hi: 'व्यवस्थापक', en: 'Admin' },
  roleMember: { hi: 'सदस्य', en: 'Member' },
  roleLinked: { hi: 'जुड़ा', en: 'Linked' },
  youBelong: { hi: 'आप यहीं के हैं', en: 'You belong here' },
  notShown: { hi: 'नहीं दिखाया गया', en: 'not shown' },
  noneYouCanSee: { hi: 'कोई नहीं जिसे आप देख सकें', en: 'None you can see' },
  noParent: { hi: 'इस वृक्ष में आपके माता-पिता या साथी नहीं हैं', en: 'No parent or partner of yours is in this tree' },
  closeProfile: { hi: 'प्रोफ़ाइल बंद करें', en: 'Close profile' },
  notConnected: { hi: 'अभी जुड़े नहीं', en: 'Not connected yet' },
  male: { hi: 'पुरुष', en: 'Male' },
  female: { hi: 'स्त्री', en: 'Female' },
  other: { hi: 'अन्य', en: 'Other' },
  gender: { hi: 'लिंग', en: 'Gender' },
  passedAway: { hi: 'गुज़र चुके हैं', en: 'Has passed away' },
  firstName: { hi: 'पहला नाम', en: 'First name' },
  surname: { hi: 'उपनाम', en: 'Surname' },
  save: { hi: 'सहेजें', en: 'Save' },
  cancel: { hi: 'रद्द', en: 'Cancel' },
});

export type CopyKey = keyof typeof UI;

export function t(lang: Lang, key: CopyKey): string {
  return UI[key][lang];
}

/** Fills `{name}` style holes. The value is never translated. */
export function fill(lang: Lang, key: CopyKey, holes: Record<string, string>): string {
  return t(lang, key).replace(/\{(\w+)\}/g, (_, name: string) => holes[name] ?? '');
}

export function parseLang(value: unknown): Lang | null {
  return value === 'hi' || value === 'en' ? value : null;
}

/** Hindi when a browser language starts with `hi`. Otherwise English. */
export function languageFromDevice(languages: readonly string[]): Lang {
  return languages.some((language) => language.toLowerCase().startsWith('hi')) ? 'hi' : 'en';
}

export function loadLanguage(storage: Pick<Storage, 'getItem'> = localStorage, languages: readonly string[] = deviceLanguages()): Lang {
  try {
    return parseLang(storage.getItem(LANG_KEY)) ?? languageFromDevice(languages);
  } catch {
    return languageFromDevice(languages);
  }
}

export function saveLanguage(lang: Lang, storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(LANG_KEY, lang);
    return true;
  } catch {
    return false;
  }
}

function deviceLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return ['en'];
  const list = navigator.languages?.length ? navigator.languages : [navigator.language];
  return list.filter((language): language is string => typeof language === 'string');
}

interface LanguageValue {
  lang: Lang;
  setLang(lang: Lang): void;
}

const LanguageContext = createContext<LanguageValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => loadLanguage());
  const setLang = (next: Lang) => {
    setLangState(next);
    saveLanguage(next);
  };
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return createElement(LanguageContext.Provider, { value: { lang, setLang } }, children);
}

export function useLanguage(): LanguageValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error('useLanguage needs LanguageProvider');
  return value;
}
