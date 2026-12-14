/**
 * Dates typed as DD-MM-YYYY and kept as YYYY-MM-DD.
 * A year already saved on its own (or a year and month) stays readable and is
 * not rewritten until someone replaces it with a full date or clears it.
 */

const FULL = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY = /^(\d{2})-(\d{2})-(\d{4})$/;

export function isFullIsoDate(value: string | undefined): boolean {
  const m = FULL.exec((value ?? '').trim());
  if (!m) return false;
  return calendarDay(+m[1], +m[2], +m[3]);
}

/** True when the stored text is a real calendar day written YYYY-MM-DD. */
function calendarDay(year: number, month: number, day: number): boolean {
  if (year < 1 || month < 1 || month > 12 || day < 1) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** What the field shows. A full date is DD-MM-YYYY. Anything else is left as stored. */
export function formatStoredDate(stored: string | undefined): string {
  const text = (stored ?? '').trim();
  const m = FULL.exec(text);
  if (!m || !calendarDay(+m[1], +m[2], +m[3])) return text;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** DD-MM-YYYY as YYYY-MM-DD. Null when it is empty of a real day, including a year on its own. */
export function parseDisplayDate(text: string): string | null {
  const m = DMY.exec(text.trim());
  if (!m) return null;
  const day = +m[1];
  const month = +m[2];
  const year = +m[3];
  if (!calendarDay(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * What to keep after a change in the field.
 * Empty clears the date. A full DD-MM-YYYY becomes ISO.
 * The same text the legacy value already showed is kept, and not rewritten.
 * Anything else, including a freshly typed year, is refused.
 */
export function interpretDateInput(text: string, original: string | undefined): { stored: string; valid: boolean } {
  const trimmed = text.trim();
  if (!trimmed) return { stored: '', valid: true };
  const iso = parseDisplayDate(trimmed);
  if (iso) return { stored: iso, valid: true };
  const legacy = (original ?? '').trim();
  if (legacy && !isFullIsoDate(legacy) && trimmed === formatStoredDate(legacy)) return { stored: legacy, valid: true };
  return { stored: legacy, valid: false };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const WEEKDAY_LABELS = WEEKDAYS;

export function monthCells(year: number, month: number): { year: number; month: number; day: number; inMonth: boolean }[] {
  const first = new Date(year, month - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(year, month - 1, 1 - lead);
  const cells = [];
  for (let i = 0; i < 42; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      inMonth: date.getMonth() === month - 1,
    });
  }
  return cells;
}

export function isoOf(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const date = new Date(year, month - 1 + by, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthTitle(year: number, month: number): string {
  return `${MONTHS[month - 1]} ${year}`;
}
