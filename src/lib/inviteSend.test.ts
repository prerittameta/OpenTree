import { describe, expect, it } from 'vitest';
import { inviteDestinations, sendKind, whatsAppDigits } from './inviteSend';

describe('a number for WhatsApp', () => {
  it('puts 91 in front of a 10-digit Indian mobile', () => {
    expect(whatsAppDigits('9876543210')).toBe('919876543210');
    expect(whatsAppDigits('98765 43210')).toBe('919876543210');
    expect(whatsAppDigits('+91 98765 43210')).toBe('919876543210');
    expect(whatsAppDigits('5123456789')).toBe('5123456789');
  });
});

describe('WhatsApp or email', () => {
  it('chooses from what was typed', () => {
    expect(sendKind('9876543210')).toBe('whatsapp');
    expect(sendKind('meera@example.com')).toBe('email');
    expect(sendKind('hello')).toBeNull();
  });

  it('uses a readable WhatsApp number, or the phone when WhatsApp is empty, and never a hidden one', () => {
    expect(inviteDestinations(true, { whatsapp: '9876543210', phone: '6000000000', email: 'a@b.co' })).toEqual({
      whatsapp: '9876543210',
      email: 'a@b.co',
    });
    expect(inviteDestinations(true, { whatsapp: '', phone: '6000000000', email: '' })).toEqual({
      whatsapp: '6000000000',
      email: null,
    });
    expect(inviteDestinations(false, { whatsapp: '9876543210', phone: '6000000000', email: 'a@b.co' })).toEqual({
      whatsapp: null,
      email: null,
    });
  });
});
