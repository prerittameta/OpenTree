/**
 * The addresses of the app, and who may be where. Pure: no browser in here, so the
 * rules can be tested. The app has no router library; src/lib/router.ts only
 * carries these addresses in and out of the browser's address bar and history.
 *
 *   /                the page before signing in (signed in, it goes on to /home)
 *   /sign-in         signing in (?next= says where to go after)
 *   /home            the grove home
 *   /tree/<id>       one tree, by the id of its family, never by a name
 *   /about /privacy /terms   plain pages the host serves as files, not part of the app
 *
 * Nothing in an address is ever a person's or a family's name, and nothing in an
 * address is believed until it has been read through `parseAddress`.
 */

/** A page that needs someone signed in, and the one a sign-in comes back to. */
export type Wanted = { page: 'home' } | { page: 'tree'; id: string };

export type Address =
  | { page: 'start' }
  | { page: 'sign-in'; next: Wanted | null }
  | Wanted
  /** `/tree/…` where the id cannot be one: not available, like any id that is not the viewer's to see. */
  | { page: 'tree'; id: null }
  | { page: 'static'; path: StaticPath }
  | { page: 'missing' };

export const STATIC_PATHS = ['/about/', '/privacy/', '/terms/'] as const;
export type StaticPath = (typeof STATIC_PATHS)[number];

export const START: Address = { page: 'start' };
export const HOME: Wanted = { page: 'home' };

/** What a family id looks like: a uuid today. Anything else is refused before it is looked up or put in an address. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The wanted page, or null when it is not one a sign-in can lead to. */
function wanted(address: Address): Wanted | null {
  if (address.page === 'home') return address;
  if (address.page === 'tree' && address.id !== null) return { page: 'tree', id: address.id };
  return null;
}

/** Reads a path such as `/tree/abc`. A trailing slash makes no difference. */
export function parsePath(pathname: string): Address {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '' || path === '/') return START;
  if (path === '/sign-in') return { page: 'sign-in', next: null };
  if (path === '/home') return HOME;
  const asStatic = STATIC_PATHS.find((known) => known.slice(0, -1) === path);
  if (asStatic) return { page: 'static', path: asStatic };
  const parts = path.split('/');
  if (parts[1] === 'tree' && parts.length === 3) {
    let id = '';
    try {
      id = decodeURIComponent(parts[2]);
    } catch {
      // Not even a readable segment: it is not an id.
    }
    return { page: 'tree', id: ID.test(id) ? id : null };
  }
  return { page: 'missing' };
}

/** Reads where a sign-in is to go, from `?next=`. Only the app's own signed-in pages count; anything else is nothing. */
export function parseNext(raw: string | null | undefined): Wanted | null {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, 'https://app.invalid');
  } catch {
    return null;
  }
  if (url.origin !== 'https://app.invalid') return null;
  return wanted(parsePath(url.pathname));
}

/** Reads the path and the query of the browser's address, such as `/sign-in?next=%2Fhome`. */
export function parseLocation(location: string): Address {
  // Split by hand: handed to `new URL`, a path that starts with // would be read as a host.
  const q = location.indexOf('?');
  const address = parsePath(q < 0 ? location : location.slice(0, q));
  return address.page === 'sign-in' ? { page: 'sign-in', next: parseNext(new URLSearchParams(q < 0 ? '' : location.slice(q)).get('next')) } : address;
}

/** The path of a page that needs someone signed in. Built from its parts, never from text that came in. */
export function wantedPath(page: Wanted): string {
  return page.page === 'home' ? '/home' : `/tree/${encodeURIComponent(page.id)}`;
}

/** The path and query for an address. */
export function addressPath(address: Address): string {
  switch (address.page) {
    case 'start':
      return '/';
    case 'sign-in': {
      const next = address.next && address.next.page !== 'home' ? address.next : null;
      return next ? `/sign-in?next=${encodeURIComponent(wantedPath(next))}` : '/sign-in';
    }
    case 'home':
      return '/home';
    case 'tree':
      return address.id === null ? '/tree' : wantedPath(address);
    case 'static':
      return address.path;
    case 'missing':
      return '/';
  }
}

/** The sign-in a signed-out visitor is sent to for the page they asked for. */
export function signInFor(page: Wanted | null): Address {
  return { page: 'sign-in', next: page && page.page !== 'home' ? page : null };
}

/** Where a sign-in started from this address comes back to: the page wanted, or home. */
export function comesBackTo(address: Address): Wanted {
  return address.page === 'sign-in' && address.next ? address.next : HOME;
}

/** Where someone has to be sent from this address, given whether anyone is signed in, or null when it may be shown. */
export function redirectFor(address: Address, signedIn: boolean): Address | null {
  switch (address.page) {
    case 'start':
      return signedIn ? HOME : null;
    case 'sign-in':
      return signedIn ? comesBackTo(address) : null;
    case 'home':
    case 'tree':
      return signedIn ? null : signInFor(wanted(address));
    default:
      return null;
  }
}

/** Which of the viewer's trees an address opens: the family's id, or null when it is not one the viewer can see. */
export function treeToShow(address: Address, visibleFamilyIds: ReadonlySet<string>): string | null {
  return address.page === 'tree' && address.id !== null && visibleFamilyIds.has(address.id) ? address.id : null;
}
