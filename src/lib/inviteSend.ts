/**
 * Opening WhatsApp or email with an invitation, on the inviter's own device.
 * A number or address typed here is only put in that link. It is not written
 * anywhere, and a number the inviter may not read is never put in a link.
 */
import type { Lang } from '../types';
import { fill } from './i18n';

/** An address that can go in mailto, same shape as a contact email on a profile. */
const PLAIN_EMAIL = /^[^\s@?&#%,;:<>"]+@[^\s@?&#%,;:<>"]+\.[^\s@?&#%,;:<>"]+$/;

/**
 * Digits for wa.me. A 10-digit Indian mobile, starting 6 to 9, gets 91 in front.
 * Anything else is the digits already there, including a number that already has a country code.
 */
export function whatsAppDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return /^[6-9]\d{9}$/.test(digits) ? `91${digits}` : digits;
}

export type SendKind = 'whatsapp' | 'email';

/**
 * What a typed address opens. An email opens mail. A number of at least 10 digits
 * opens WhatsApp. Anything else opens neither.
 */
export function sendKind(typed: string): SendKind | null {
  const value = typed.trim();
  if (PLAIN_EMAIL.test(value)) return 'email';
  if (value.includes('@')) return null;
  return whatsAppDigits(value).length >= 10 ? 'whatsapp' : null;
}

/** Where a made code can be sent, only from contact the inviter is allowed to read. */
export function inviteDestinations(
  canReadContact: boolean,
  person: { whatsapp?: string; phone?: string; email?: string },
): { whatsapp: string | null; email: string | null } {
  if (!canReadContact) return { whatsapp: null, email: null };
  const written = (person.whatsapp ?? '').trim();
  const fromPhone = written ? '' : (person.phone ?? '').trim();
  const waSource = written || fromPhone;
  const digits = waSource ? whatsAppDigits(waSource) : '';
  const email = (person.email ?? '').trim();
  return {
    whatsapp: digits.length >= 10 ? waSource : null,
    email: PLAIN_EMAIL.test(email) ? email : null,
  };
}

export function inviteLetter(
  lang: Lang,
  parts: { who: string; inviter: string; family: string; code: string; date: string },
): { subject: string; body: string } {
  return { subject: fill(lang, 'inviteSubject', parts), body: fill(lang, 'inviteBody', parts) };
}

export function whatsAppUrl(rawNumber: string, body: string): string {
  return `https://wa.me/${whatsAppDigits(rawNumber)}?text=${encodeURIComponent(body)}`;
}

export function mailUrl(email: string, subject: string, body: string): string {
  return `mailto:${email.trim()}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
