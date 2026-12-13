import { describe, expect, it } from 'vitest';
import { readArrival } from './arrival';

const app = 'http://localhost:5184/';

describe('what a sign-in link leaves in the address', () => {
  it('leaves an ordinary address as it is', () => {
    expect(readArrival(app)).toEqual({ clean: app, code: false, failed: false, carriedSession: false });
    expect(readArrival(`${app}?practice`).clean).toBe(`${app}?practice`);
    expect(readArrival(`${app}#about`).clean).toBe(`${app}#about`);
  });

  it('takes a session out of the address, wherever it sits, and says it was there', () => {
    const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln';
    for (const address of [
      `${app}#access_token=${token}&expires_at=1797200000&expires_in=3600&refresh_token=abc123&token_type=bearer&type=magiclink`,
      `${app}#refresh_token=abc123`,
      `${app}?access_token=${token}&refresh_token=abc123`,
      `${app}?practice#access_token=${token}&refresh_token=abc123&token_type=bearer`,
    ]) {
      const arrival = readArrival(address);
      expect(arrival.carriedSession, address).toBe(true);
      expect(arrival.clean).not.toContain(token);
      expect(arrival.clean).not.toContain('abc123');
      expect(arrival.clean).not.toMatch(/access_token|refresh_token|token_type|expires/);
    }
    expect(readArrival(`${app}?practice#access_token=${token}&refresh_token=abc123`).clean).toBe(`${app}?practice`);
  });

  it('keeps the one-time code for the sign-in to use, and notes it', () => {
    expect(readArrival(`${app}?code=1234-abcd`)).toEqual({ clean: `${app}?code=1234-abcd`, code: true, failed: false, carriedSession: false });
  });

  it('notes a link the server turned down, and clears what it says from the address', () => {
    const inFragment = readArrival(`${app}#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`);
    expect(inFragment).toEqual({ clean: app, code: false, failed: true, carriedSession: false });
    const inQuery = readArrival(`${app}?error=access_denied&error_code=otp_expired&error_description=expired`);
    expect(inQuery).toEqual({ clean: app, code: false, failed: true, carriedSession: false });
  });
});
