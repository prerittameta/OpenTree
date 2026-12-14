import { useSyncExternalStore } from 'react';

/**
 * The browser's own address bar and history, which is all the app needs: there are a
 * handful of addresses (see address.ts) and no library to carry them. The back and
 * forward buttons, reloading and opening in a new tab work because every page has an address.
 */

const CHANGED = 'open-tree:navigate';

/** The path and query shown in the address bar. */
export function currentLocation(): string {
  return window.location.pathname + window.location.search;
}

/** Under `npm run dev`, `?practice` selects the practice server and has to survive moving between pages. */
function carry(to: string): string {
  if (!import.meta.env.DEV || !new URLSearchParams(window.location.search).has('practice')) return to;
  const url = new URL(to, window.location.origin);
  url.searchParams.set('practice', '');
  return url.pathname + url.search;
}

/** Goes to a path of this site. `replace` puts it in the place of the current entry of the history, for a redirect. */
export function go(to: string, { replace = false }: { replace?: boolean } = {}) {
  const target = carry(to);
  if (target === currentLocation()) return;
  if (replace) window.history.replaceState(null, '', target);
  else {
    window.history.pushState(null, '', target);
    window.scrollTo(0, 0);
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(listener: () => void) {
  window.addEventListener('popstate', listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(CHANGED, listener);
  };
}

/** The path and query of the address bar, kept up to date as the person moves. */
export function useLocation(): string {
  return useSyncExternalStore(subscribe, currentLocation);
}
