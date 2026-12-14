/**
 * Where a sign-in comes back to: the address Google, or the link in an email, sends
 * the person to. It is the only place the app decides this, so that a phone app can
 * answer to an address of its own, such as opentree://sign-in, by changing this
 * function and nothing in the screens.
 *
 * Whatever it returns must also be listed under Redirect URLs in the project's
 * Authentication settings, or the project sends the person to its own Site URL instead.
 */
export function returnAddress(): string {
  return window.location.origin + window.location.pathname;
}
