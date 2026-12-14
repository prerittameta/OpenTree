import { describe, expect, it } from 'vitest';
import { UI, languageFromDevice, loadLanguage, t, type CopyKey } from './i18n';

describe('the word list', () => {
  const keys = Object.keys(UI) as CopyKey[];

  it('has Hindi and English for every key, and neither side is blank', () => {
    expect(keys.length).toBeGreaterThan(40);
    for (const key of keys) {
      expect(UI[key].hi.trim(), `${key} hindi`).not.toBe('');
      expect(UI[key].en.trim(), `${key} english`).not.toBe('');
    }
  });

  it('does not put both languages on one line', () => {
    for (const key of keys) {
      expect(UI[key].hi, key).not.toMatch(/ \/ /);
      expect(UI[key].en, key).not.toMatch(/ \/ /);
    }
  });

  it('reads a key in the language that was asked for', () => {
    expect(t('hi', 'wife')).toBe('पत्नी');
    expect(t('en', 'wife')).toBe('Wife');
  });

  it('has both languages for the signed-out page, including every rotating line', () => {
    const landing = {
      landingTitle: { hi: 'पूरा परिवार, एक जगह।', en: 'Your whole family, in one place.' },
      landingLine1: { hi: 'क्योंकि “अंकल” कभी एक शब्द नहीं था।', en: 'Because "uncle" was never one word.' },
      landingLine2: { hi: 'मामा, चाचा, फूफा, मौसा — सब साफ़।', en: 'Mama, chacha, fufa, mausa — decoded.' },
      landingLine3: { hi: 'हर रिश्ता, अपने सही नाम से।', en: 'Every rishta, called by its right name.' },
      landingLine4: { hi: 'कौन किसका क्या लगता है? WhatsApp ग्रुप से नहीं, Open Tree से पूछिए।', en: 'Who is whose? Ask Open Tree, not the WhatsApp group.' },
      landingLine5: { hi: 'अगली बार शादी में कोई पूछे, “पहचाना मुझे?”', en: 'For the next time someone at a shaadi asks, "Pehchana mujhe?"' },
      linkBody: { hi: 'जब परिवार जुड़ते हैं, कोई अपने पक्ष का नियंत्रण नहीं खोता।', en: 'When families join, nobody loses control of their own side.' },
      linkMore: { hi: 'दो परिवार एक शादी पर मिलते हैं, और हर पक्ष अपनी अनुमतियाँ रखता है।', en: 'Two families meet at a marriage, and each keeps its own permissions.' },
      forIndianBody: { hi: 'गोत्र, कुल, और हर रिश्ता, जैसे आपका परिवार कहता है।', en: 'Gotra, kul, and every rishta, the way your family actually says them.' },
      forIndianMore: { hi: 'हर रिश्ता आपकी भाषा में, और जो जा चुके हैं उनके लिए गेंदे की माला।', en: 'Every relation in your language, and a marigold garland for those who have passed.' },
      openBody: { hi: 'आपके परिवार का इतिहास किसी के विज्ञापनों की सूची नहीं है।', en: "Your family history isn't anyone's ad inventory." },
      openMore: { hi: 'मुफ़्त, बिना विज्ञापन के।', en: 'Free to use, with no advertising.' },
      privacyBody: { hi: 'आपका परिवार, आपकी शर्तों पर। आपकी जानकारी, आपकी शर्तों पर।', en: 'Your family, on your terms. Your details, on yours.' },
      privacyMore: {
        hi: 'फ़ोन और पता, जन्मदिन, और बाकी जानकारी, हर समूह के लिए आप खुद चुनते हैं कि कौन देखे।',
        en: 'You choose who sees your phone and address, your birthday, and your other details, each group on its own.',
      },
    } as const satisfies Record<string, { hi: string; en: string }>;
    for (const key of Object.keys(landing) as (keyof typeof landing)[]) {
      expect(UI[key], key).toBeDefined();
      expect(t('hi', key)).toBe(landing[key].hi);
      expect(t('en', key)).toBe(landing[key].en);
    }
  });
});

describe('the language remembered on this browser', () => {
  const storage = () => {
    const bag = new Map<string, string>();
    return {
      getItem: (key: string) => bag.get(key) ?? null,
      setItem: (key: string, value: string) => bag.set(key, value),
    };
  };

  it('follows the device when nothing is saved: Hindi only if a language starts with hi', () => {
    const empty = storage();
    expect(loadLanguage(empty, ['en-GB', 'en'])).toBe('en');
    expect(loadLanguage(empty, ['hi-IN', 'en'])).toBe('hi');
    expect(loadLanguage(empty, ['en', 'hi'])).toBe('hi');
    expect(languageFromDevice(['fr'])).toBe('en');
  });

  it('uses a saved choice ahead of the device', () => {
    const kept = storage();
    kept.setItem('open-tree:lang', 'hi');
    expect(loadLanguage(kept, ['en-US'])).toBe('hi');
    kept.setItem('open-tree:lang', 'en');
    expect(loadLanguage(kept, ['hi'])).toBe('en');
  });
});
