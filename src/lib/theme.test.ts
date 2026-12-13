import { describe, expect, it } from 'vitest';
import indexHtml from '../../index.html?raw';
import tokensCss from '../tokens.css?raw';
import { sampleData } from '../data/sample';
import { blankTree } from './store';
import {
  DEFAULT_THEME,
  DEVICE_DARK,
  FAMILY_COLORS,
  THEME_KEY,
  THEME_LABEL,
  THEME_SETTINGS,
  familyColor,
  familyTextColor,
  loadThemeSetting,
  parseThemeSetting,
  resolveTheme,
  ringColors,
  saveThemeSetting,
} from './theme';

/** A stand-in for the browser's storage. */
function memory(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

const blocked = {
  getItem(): string | null {
    throw new Error('storage is blocked');
  },
  setItem(): void {
    throw new Error('storage is blocked');
  },
};

describe('theme setting', () => {
  it('offers light, dark and match the device, in that order', () => {
    expect(THEME_SETTINGS).toEqual(['light', 'dark', 'device']);
    expect(THEME_SETTINGS.map((s) => THEME_LABEL[s])).toEqual(['Light', 'Dark', 'Match the device']);
  });

  it('opens in light until someone changes it', () => {
    expect(DEFAULT_THEME).toBe('light');
    expect(loadThemeSetting(memory())).toBe('light');
    expect(resolveTheme(loadThemeSetting(memory()), true)).toBe('light');
  });

  it('remembers each choice across reloads', () => {
    for (const setting of THEME_SETTINGS) {
      const storage = memory();
      expect(saveThemeSetting(setting, storage)).toBe(true);
      expect(storage.kept.get(THEME_KEY)).toBe(setting);
      expect(loadThemeSetting(storage)).toBe(setting);
    }
  });

  it('treats anything it does not know as never chosen', () => {
    for (const junk of ['', 'DARK', 'system', 'auto', '1', 'null']) expect(loadThemeSetting(memory({ [THEME_KEY]: junk }))).toBe('light');
    for (const junk of [null, undefined, 0, true, {}, ['dark']]) expect(parseThemeSetting(junk)).toBe('light');
  });

  it('falls back to light when the browser blocks storage', () => {
    expect(loadThemeSetting(blocked)).toBe('light');
    expect(saveThemeSetting('dark', blocked)).toBe(false);
  });

  it('follows the device only for match the device', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('light', false)).toBe('light');
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('device', true)).toBe('dark');
    expect(resolveTheme('device', false)).toBe('light');
  });
});

describe('the script in index.html that sets the theme before the first paint', () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1] ?? '';

  /** Runs the script as a browser would and returns the theme it left on <html>, if any. */
  function run(storage: Pick<Storage, 'getItem'>, deviceIsDark: boolean): string | undefined {
    const document = { documentElement: { dataset: {} as Record<string, string> } };
    const matchMedia = (query: string) => ({ matches: query === DEVICE_DARK && deviceIsDark });
    new Function('localStorage', 'matchMedia', 'document', script)(storage, matchMedia, document);
    return document.documentElement.dataset.theme;
  }

  it('reads the same key and the same device setting as the app', () => {
    expect(script).toContain(`'${THEME_KEY}'`);
    expect(script).toContain(`'${DEVICE_DARK}'`);
  });

  it.each([
    [null, false],
    [null, true],
    ['light', false],
    ['light', true],
    ['dark', false],
    ['dark', true],
    ['device', false],
    ['device', true],
    ['junk', true],
  ] as [string | null, boolean][])('agrees with the app when %s is saved and the device is dark: %s', (saved, deviceIsDark) => {
    const storage = memory(saved === null ? {} : { [THEME_KEY]: saved });
    const theme = resolveTheme(loadThemeSetting(storage), deviceIsDark);
    // Light is what the page shows with nothing set, so the script only ever turns dark on.
    expect(run(storage, deviceIsDark) ?? 'light').toBe(theme);
  });

  it('leaves the page light when the browser blocks storage', () => {
    expect(run(blocked, true)).toBeUndefined();
  });
});

describe('family colours', () => {
  it('turns a colour name into the token the theme fills in', () => {
    expect(familyColor('marigold')).toBe('var(--family-marigold)');
    expect(familyColor('teal')).toBe('var(--family-teal)');
    expect(familyTextColor('marigold')).toBe('var(--family-marigold-text)');
    expect(familyTextColor('teal')).toBe('var(--family-teal-text)');
  });

  it('gives trees saved before the themes the same tokens', () => {
    expect(familyColor('#f4a300')).toBe('var(--family-marigold)');
    expect(familyColor('#F4A300')).toBe('var(--family-marigold)');
    expect(familyColor('#45c2b1')).toBe('var(--family-teal)');
    expect(familyTextColor('#45c2b1')).toBe('var(--family-teal-text)');
  });

  it('uses a colour it does not know as it is', () => {
    expect(familyColor('#7755aa')).toBe('#7755aa');
    expect(familyTextColor('rebeccapurple')).toBe('rebeccapurple');
  });

  it('gives a person the rings of their families, in their own order', () => {
    const { families } = sampleData();
    expect(ringColors({ families: ['sharma'] }, families)).toEqual(['var(--family-marigold)']);
    expect(ringColors({ families: ['sharma', 'mishra'] }, families)).toEqual(['var(--family-marigold)', 'var(--family-teal)']);
    expect(ringColors({ families: ['mishra', 'sharma'] }, families)).toEqual(['var(--family-teal)', 'var(--family-marigold)']);
    expect(ringColors({ families: ['gone'] }, families)).toEqual([]);
  });

  it('stores a colour name in the sample family and in a new tree', () => {
    for (const family of [...sampleData().families, ...blankTree().families]) expect(FAMILY_COLORS).toContain(family.color);
  });
});

describe('colour tokens', () => {
  const blocks = [...tokensCss.matchAll(/(:root[^{]*)\{([^}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    names: [...m[2].matchAll(/(--[\w-]+)\s*:/g)].map((n) => n[1]),
    scheme: /color-scheme:\s*(\w+)/.exec(m[2])?.[1],
  }));
  const [light, dark, shared] = blocks;
  const defined = new Set(blocks.flatMap((b) => b.names));

  it('has a light table, a dark table and a few colours shared by both', () => {
    expect(blocks.map((b) => b.selector)).toEqual([':root', ":root[data-theme='dark']", ':root']);
    expect(light.scheme).toBe('light');
    expect(dark.scheme).toBe('dark');
    expect(light.names.length).toBeGreaterThan(40);
  });

  it('gives every themed colour a light and a dark value, in the same order', () => {
    expect(dark.names).toEqual(light.names);
    expect(new Set(light.names).size).toBe(light.names.length);
    for (const name of shared.names) expect(light.names).not.toContain(name);
  });

  it('has a ring and a text colour for every family colour', () => {
    for (const name of FAMILY_COLORS) {
      expect(light.names).toContain(`--family-${name}`);
      expect(light.names).toContain(`--family-${name}-text`);
    }
  });

  const sources = import.meta.glob<string>(['/src/**/*.{css,ts,tsx}', '!/src/**/*.test.ts'], { query: '?raw', import: 'default', eager: true });
  const files = Object.entries(sources).map(([path, text]) => ({ path: path.slice(1), text }));

  it('is the only place a colour is written', () => {
    expect(files.length).toBeGreaterThan(15);
    const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\(/gi;
    // The colours stored in trees saved before the themes are data to recognise, not colours to draw with.
    const savedBeforeThemes = ['#f4a300', '#45c2b1'];
    const stray = files
      .filter((f) => f.path !== 'src/tokens.css')
      .flatMap((f) => (f.text.match(literal) ?? []).filter((hit) => !(f.path === 'src/lib/theme.ts' && savedBeforeThemes.includes(hit))).map((hit) => `${f.path}: ${hit}`));
    expect(stray).toEqual([]);
    expect(indexHtml.match(literal) ?? []).toEqual([]);
  });

  it('is where every colour used in the styles and components comes from', () => {
    // Custom properties that are not colours: fonts, type sizes and the zoom level of the canvas.
    const notColours = /^--(serif|sans|step-|k$)/;
    const used = new Set(files.flatMap((f) => [...f.text.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1])).filter((name) => !notColours.test(name)));
    // Built from a number or a name at run time.
    for (let i = 1; i <= 8; i++) used.add(`--tint-${i}`);
    used.delete('--tint-');
    used.delete('--family-');
    for (const name of FAMILY_COLORS) used.add(`--family-${name}`).add(`--family-${name}-text`);

    expect([...used].filter((name) => !defined.has(name))).toEqual([]);
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });
});
