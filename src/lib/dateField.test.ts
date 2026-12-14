import { describe, expect, it } from 'vitest';
import { formatStoredDate, interpretDateInput, parseDisplayDate } from './dateField';

describe('date field', () => {
  it('shows and reads a full date as DD-MM-YYYY, stored as ISO', () => {
    expect(formatStoredDate('1962-08-15')).toBe('15-08-1962');
    expect(parseDisplayDate('15-08-1962')).toBe('1962-08-15');
    expect(interpretDateInput('15-08-1962', '')).toEqual({ stored: '1962-08-15', valid: true });
  });

  it('treats an empty field as no date', () => {
    expect(formatStoredDate('')).toBe('');
    expect(formatStoredDate(undefined)).toBe('');
    expect(parseDisplayDate('')).toBeNull();
    expect(interpretDateInput('   ', '1962-08-15')).toEqual({ stored: '', valid: true });
  });

  it('shows a legacy year on its own and does not rewrite it until it is replaced', () => {
    expect(formatStoredDate('1962')).toBe('1962');
    expect(parseDisplayDate('1962')).toBeNull();
    expect(interpretDateInput('1962', '1962')).toEqual({ stored: '1962', valid: true });
    expect(interpretDateInput('15-08-1962', '1962')).toEqual({ stored: '1962-08-15', valid: true });
    expect(interpretDateInput('', '1962')).toEqual({ stored: '', valid: true });
  });

  it('refuses a bad string, a year typed in fresh, and a day that is not on the calendar', () => {
    expect(parseDisplayDate('not a date')).toBeNull();
    expect(parseDisplayDate('32-01-2020')).toBeNull();
    expect(parseDisplayDate('15-13-2020')).toBeNull();
    expect(parseDisplayDate('29-02-2021')).toBeNull();
    expect(parseDisplayDate('29-02-2024')).toBe('2024-02-29');
    expect(interpretDateInput('nope', '1962')).toEqual({ stored: '1962', valid: false });
    expect(interpretDateInput('1963', '1962')).toEqual({ stored: '1962', valid: false });
    expect(interpretDateInput('1962', '')).toEqual({ stored: '', valid: false });
    expect(interpretDateInput('31-02-2000', '')).toEqual({ stored: '', valid: false });
  });
});
