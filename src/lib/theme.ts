import type { Family, Person } from '../types';

/** What the person chose in the menu. */
export type ThemeSetting = 'light' | 'dark' | 'device';

/** What is on screen. */
export type Theme = 'light' | 'dark';

/** index.html reads this key too, before the first paint. */
export const THEME_KEY = 'open-tree:theme';
export const DEFAULT_THEME: ThemeSetting = 'light';
export const DEVICE_DARK = '(prefers-color-scheme: dark)';

export const THEME_LABEL: Record<ThemeSetting, string> = {
  light: 'Light',
  dark: 'Dark',
  device: 'Match the device',
};

export const THEME_SETTINGS = Object.keys(THEME_LABEL) as ThemeSetting[];

/** Anything that is not one of the three settings counts as "never chosen". */
export function parseThemeSetting(value: unknown): ThemeSetting {
  return THEME_SETTINGS.includes(value as ThemeSetting) ? (value as ThemeSetting) : DEFAULT_THEME;
}

export function resolveTheme(setting: ThemeSetting, deviceIsDark: boolean): Theme {
  if (setting === 'device') return deviceIsDark ? 'dark' : 'light';
  return setting;
}

export function loadThemeSetting(storage: Pick<Storage, 'getItem'> = localStorage): ThemeSetting {
  try {
    return parseThemeSetting(storage.getItem(THEME_KEY));
  } catch {
    // A browser that blocks storage opens in the light theme.
    return DEFAULT_THEME;
  }
}

/** Returns false when the browser refuses to remember the choice. */
export function saveThemeSetting(setting: ThemeSetting, storage: Pick<Storage, 'setItem'> = localStorage): boolean {
  try {
    storage.setItem(THEME_KEY, setting);
    return true;
  } catch {
    return false;
  }
}

/** The family colours that have a light and a dark value in tokens.css. */
export const FAMILY_COLORS = ['marigold', 'teal'] as const;
export type FamilyColor = (typeof FAMILY_COLORS)[number];

/** Trees saved before the themes hold the colour itself. These are those colours, not ones to draw with. */
const SAVED_BEFORE_THEMES: Record<string, FamilyColor> = {
  '#f4a300': 'marigold',
  '#45c2b1': 'teal',
};

function familyToken(color: string): FamilyColor | null {
  const name = SAVED_BEFORE_THEMES[color.toLowerCase()] ?? color;
  return FAMILY_COLORS.includes(name as FamilyColor) ? (name as FamilyColor) : null;
}

/**
 * The CSS colour for a family's ring. A family stores the name of a colour,
 * and the theme supplies its value. A colour this app does not know, such as
 * one typed into a saved copy by hand, is used as it is in both themes.
 */
export function familyColor(color: string): string {
  const token = familyToken(color);
  return token ? `var(--family-${token})` : color;
}

/** The ring colours of the families a person belongs to, in the person's own order. */
export function ringColors(person: Pick<Person, 'families'>, families: Family[]): string[] {
  return person.families.flatMap((id) => {
    const family = families.find((f) => f.id === id);
    return family?.color ? [familyColor(family.color)] : [];
  });
}

/** The same colour, deep enough to read as the family's name on the canvas. */
export function familyTextColor(color: string): string {
  const token = familyToken(color);
  return token ? `var(--family-${token}-text)` : color;
}
