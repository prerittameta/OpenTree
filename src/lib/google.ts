/**
 * What the app takes from a Google sign-in: a name and a picture, to offer when the
 * person starts a tree or joins one. Nothing else of Google's is read or kept.
 *
 * The details are read from the identities listed on the account, not from the account's
 * own editable notes. They are only an offer to prefill the person's own form: the server
 * decides what may be written, and the person can change every value before it is.
 */
import type { GoogleDetails } from './backend';
import { isPhoto } from './remote';

const text = (value: unknown, limit = 80): string => (typeof value === 'string' ? value.trim().slice(0, limit) : '');

/** The hosts Google serves profile pictures from. A picture from anywhere else is neither offered nor fetched. */
const PICTURE_HOSTS = /^lh[3-6]\.googleusercontent\.com$/;

export function photoAddress(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined;
    if (!PICTURE_HOSTS.test(url.hostname)) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** Asks Google's picture server for a bigger picture than the 96 pixels it gives by default. */
export function largerPhoto(address: string): string {
  return address.replace(/=s\d+(-c)?$/, '=s240-c');
}

/** The name and picture in what Google said about the person, as the project recorded it. */
export function detailsFromIdentity(data: unknown): GoogleDetails | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const said = data as Record<string, unknown>;
  let given = text(said.given_name);
  let surname = text(said.family_name);
  if (!given) {
    const whole = text(said.full_name ?? said.name, 160);
    const cut = whole.lastIndexOf(' ');
    given = cut > 0 ? whole.slice(0, cut).trim() : whole;
    surname = cut > 0 ? whole.slice(cut + 1).trim() : '';
  }
  const photoUrl = photoAddress(said.avatar_url ?? said.picture);
  if (!given && !surname && !photoUrl) return undefined;
  return { given, surname, ...(photoUrl ? { photoUrl } : {}) };
}

/** The part of a user that carries the identities the server recorded. */
export interface UserWithIdentities {
  identities?: { provider?: string; identity_data?: unknown }[] | null;
}

export function googleDetailsOf(user: UserWithIdentities | undefined | null): GoogleDetails | undefined {
  const identity = user?.identities?.find((i) => i.provider === 'google');
  return identity ? detailsFromIdentity(identity.identity_data) : undefined;
}

/**
 * Fetches the picture and keeps it the way the app stores every photo: a small square
 * stored whole, so that nothing is fetched from Google again when the tree is opened.
 * The picture is asked for without telling Google which page asks.
 */
export function loadPhoto(address: string): Promise<string> {
  // A picture already stored whole needs no fetching. Only the practice mode of the dev server offers one.
  if (isPhoto(address)) return Promise.resolve(address);
  const safe = photoAddress(address);
  if (!safe) return Promise.reject(new Error('Not a picture from Google.'));
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => {
      try {
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        if (!side) return reject(new Error('Empty picture.'));
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 240;
        canvas.getContext('2d')!.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 240, 240);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error('The picture could not be loaded.'));
    image.src = largerPhoto(safe);
  });
}
