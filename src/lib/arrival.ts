/**
 * What the address held when the page was opened from a sign-in link, and the
 * address with all of it taken out. The app reads this once, before anything
 * else runs, and puts the clean address in the address bar straight away.
 *
 * A link from this app carries a one-time code (`?code=`), which is useless
 * anywhere but in the browser that asked for it. An address that carries a
 * session itself (`#access_token=`), as older links did, is never accepted:
 * it is removed from the address bar unread, and the person is asked for a new link.
 */

export interface Arrival {
  /** The address with nothing of a sign-in left in it. */
  clean: string;
  /** A one-time code was in the address. It is kept in `clean` for the sign-in to use, and removed after. */
  code: boolean;
  /** The server said the link has expired or was already used. */
  failed: boolean;
  /** The address carried a session. It was not read. */
  carriedSession: boolean;
}

/** Everything a sign-in can leave after the # of an address. */
const IN_FRAGMENT = ['access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'provider_token', 'provider_refresh_token', 'type', 'error', 'error_code', 'error_description', 'sb'];
/** And before it. The one-time code is not in this list: it is needed once, and removed after use. */
const IN_QUERY = ['access_token', 'refresh_token', 'error', 'error_code', 'error_description'];
const SESSION = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token'];
const FAILURE = ['error', 'error_code', 'error_description'];

export function readArrival(href: string): Arrival {
  const url = new URL(href);
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const has = (names: string[]) => names.some((name) => fragment.has(name) || url.searchParams.has(name));

  const arrival = { code: url.searchParams.has('code'), failed: has(FAILURE), carriedSession: has(SESSION) };
  if (IN_FRAGMENT.some((name) => fragment.has(name))) url.hash = '';
  for (const name of IN_QUERY) if (url.searchParams.has(name)) url.searchParams.delete(name);
  return { ...arrival, clean: url.toString() };
}
