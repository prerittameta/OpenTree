import { HOME, wantedPath, type Wanted } from './address';

/**
 * Where a sign-in comes back to: the address Google, or the link in an email, sends
 * the person to. It is the only place the app decides this, so that a phone app can
 * answer to an address of its own, such as opentree://sign-in, by changing this
 * function and nothing in the screens.
 *
 * It is this site's own address, plus the page the person wanted (home unless they
 * were sent from a tree), put together from the parts of that page. Text from the
 * address bar never reaches it, so it cannot be made to point at another site.
 *
 * Whatever it returns must also be listed under Redirect URLs in the project's
 * Authentication settings, or the project sends the person to its own Site URL instead.
 * The pattern `https://<this site>/**` covers every page this can return.
 */
export function returnAddress(page: Wanted = HOME): string {
  return window.location.origin + wantedPath(page);
}
