import { describe, expect, it } from 'vitest';
import { detailsFromIdentity, googleDetailsOf, largerPhoto, photoAddress } from './google';

const photo = 'https://lh3.googleusercontent.com/a/ACg8oc=s96-c';

describe('what is taken from Google', () => {
  it('is a name and a picture, and nothing else of what Google said', () => {
    const said = {
      sub: '1234',
      email: 'kavya@example.com',
      email_verified: true,
      iss: 'https://accounts.google.com',
      full_name: 'Kavya Rao',
      name: 'Kavya Rao',
      given_name: 'Kavya',
      family_name: 'Rao',
      locale: 'en',
      picture: photo,
      avatar_url: photo,
    };
    expect(detailsFromIdentity(said)).toEqual({ given: 'Kavya', surname: 'Rao', photoUrl: photo });
  });

  it('splits a single full name at its last space when Google gave no separate parts', () => {
    expect(detailsFromIdentity({ full_name: 'Anna Maria de Souza' })).toEqual({ given: 'Anna Maria de', surname: 'Souza' });
    expect(detailsFromIdentity({ name: 'Kavya' })).toEqual({ given: 'Kavya', surname: '' });
  });

  it('is nothing at all when Google said nothing usable', () => {
    expect(detailsFromIdentity({})).toBeUndefined();
    expect(detailsFromIdentity(null)).toBeUndefined();
    expect(detailsFromIdentity({ full_name: 42 })).toBeUndefined();
  });

  it('reads the identity the server recorded for Google, not other identities', () => {
    const user = {
      identities: [
        { provider: 'email', identity_data: { full_name: 'Not Google' } },
        { provider: 'google', identity_data: { full_name: 'Kavya Rao' } },
      ],
    };
    expect(googleDetailsOf(user)).toEqual({ given: 'Kavya', surname: 'Rao' });
    expect(googleDetailsOf({ identities: [{ provider: 'email', identity_data: { full_name: 'Not Google' } }] })).toBeUndefined();
    expect(googleDetailsOf({})).toBeUndefined();
    expect(googleDetailsOf(undefined)).toBeUndefined();
  });

  it('offers a picture only from Google’s own picture servers, over https', () => {
    expect(photoAddress(photo)).toBe(photo);
    for (const wrong of [
      'http://lh3.googleusercontent.com/a/x',
      'https://evil.example.com/a.png',
      'https://script.googleusercontent.com/macros/x',
      'https://googleusercontent.com.evil.example/a.png',
      'https://user:pw@lh3.googleusercontent.com/a',
      'https://lh3.googleusercontent.com:8443/a',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      '',
      42,
    ]) {
      expect(photoAddress(wrong)).toBeUndefined();
    }
    expect(detailsFromIdentity({ full_name: 'A B', picture: 'https://evil.example.com/a.png' })).toEqual({ given: 'A', surname: 'B' });
  });

  it('asks for a bigger picture than the default', () => {
    expect(largerPhoto(photo)).toBe('https://lh3.googleusercontent.com/a/ACg8oc=s240-c');
    expect(largerPhoto('https://lh3.googleusercontent.com/a/plain')).toBe('https://lh3.googleusercontent.com/a/plain');
  });
});
