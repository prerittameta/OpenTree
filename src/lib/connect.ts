import { readArrival } from './arrival';
import type { Backend } from './backend';
import { supabaseBackend } from './supabase';

/**
 * The server the app talks to: the hosted project. Under `npm run dev`, opening
 * the app at /?practice uses the practice database in the dev server instead,
 * which needs no hosted project and sends no email. The practice code is not
 * part of the built app.
 */
export async function connect(): Promise<Backend> {
  // Before anything else: whatever a sign-in link left in the address comes out of the
  // address bar, and out of this entry of the browser's history. A session in an
  // address is removed unread.
  const arrival = readArrival(window.location.href);
  if (arrival.clean !== window.location.href) window.history.replaceState(window.history.state, '', arrival.clean);

  if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('practice')) {
    const { practiceBackend } = await import('../dev/practiceBackend');
    return practiceBackend();
  }
  return supabaseBackend(arrival);
}
