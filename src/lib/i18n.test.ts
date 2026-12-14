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
