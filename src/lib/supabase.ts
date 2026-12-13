/**
 * The hosted project: sign-in by a link sent to an email, and the tree read and
 * changed as whoever is signed in. The project's rules decide what each account
 * may read and change; see docs/database.md.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Arrival } from './arrival';
import { Refusal, type Account, type Backend, type Row, type Store } from './backend';

/** The project and its publishable key. The key is meant to be public: without a sign-in it opens nothing. */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://msvyqbyhxywtepamntus.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY: string = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_YocuG2GcGrsJJUVpJ9LEnA_Xy3fhNP6';

/** The hosted API hands out at most this many rows for one request. */
const PAGE = 1000;

interface ApiError {
  message?: string;
  code?: string;
  status?: number;
}

/** A browser that cannot reach the server says so in its own words; none of them is a code. */
const UNREACHABLE = /failed to fetch|fetch failed|networkerror|load failed|network request failed/i;

function refusal(error: ApiError): Refusal {
  const message = error.message ?? '';
  if (UNREACHABLE.test(message)) return new Refusal('network', message);
  return new Refusal(error.code ?? '', message);
}

/** Reads and changes the tree through the hosted API, as whoever `client` is signed in as. */
export function supabaseStore(client: SupabaseClient): Store {
  return {
    async rows(source, order, isFunction) {
      const out: Row[] = [];
      for (;;) {
        let query = isFunction ? client.rpc(source, {}, { count: 'exact' }) : client.from(source).select('*', { count: 'exact' });
        for (const column of order) query = query.order(column);
        const { data, error, count } = await query.range(out.length, out.length + PAGE - 1);
        if (error) throw refusal(error);
        out.push(...((data ?? []) as Row[]));
        if (!data?.length || out.length >= (count ?? 0)) return out;
      }
    },

    async call(fn, args) {
      const { data, error } = await client.rpc(fn, args);
      if (error) throw refusal(error);
      return data;
    },

    async change(table, key, id, values) {
      // Asking for the row back is how a change that the rules matched to no row shows itself.
      const { data, error } = await client.from(table).update(values).eq(key, id).select(key);
      if (error) throw refusal(error);
      return (data ?? []).length > 0;
    },
  };
}

/** Takes the one-time code of a sign-in link out of the address, once it has been used or turned down. */
function clearCode() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return;
  url.searchParams.delete('code');
  window.history.replaceState(window.history.state, '', url.toString());
}

function sendingRefusal(error: ApiError): Refusal {
  const message = error.message ?? '';
  if (UNREACHABLE.test(message)) return new Refusal('network', message);
  if (error.code === 'email_address_not_authorized') return new Refusal('unauthorised', message);
  if (error.status === 429 || /rate_limit/.test(error.code ?? '')) return new Refusal('rate', message);
  if (error.code === 'email_address_invalid' || error.code === 'validation_failed') return new Refusal('email', message);
  return new Refusal(error.code ?? '', message);
}

/**
 * `arrival` is what the address held when the page opened. By now the address
 * bar holds nothing of it but a one-time code, if there was one.
 */
export function supabaseBackend(arrival: Arrival): Backend {

  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      // The session is kept in this browser's storage so that a reload stays signed in,
      // and is renewed in the background.
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // The link in the email carries a one-time code, not the session, and the code
      // only works in the browser that asked for the link. So a link cannot sign
      // anyone in to somebody else's account, and no session is ever in an address.
      flowType: 'pkce',
    },
  });
  const accountOf = (user: { id: string; email?: string } | undefined | null): Account | null => (user ? { id: user.id, email: user.email ?? '' } : null);

  return {
    ...supabaseStore(client),

    async account() {
      // Finishes a sign-in from a link, if the page was opened from one.
      const start = await client.auth.initialize();
      const { data, error } = await client.auth.getSession();
      clearCode();
      if (data.session) return accountOf(data.session.user);
      // An address that carried a session was cleared unread. Nobody is signed in by one.
      if (arrival.carriedSession) throw new Refusal('unusable', 'The address carried a session, which is not accepted.');
      if (arrival.failed) throw new Refusal('link', 'The link has expired or was already used.');
      // A code that was not even tried: this browser did not ask for the link.
      if (arrival.code) throw new Refusal(start.error ? 'link' : 'elsewhere', start.error?.message ?? 'The link was opened in another browser.');
      if (error) throw refusal(error);
      return null;
    },

    watch(onChange) {
      const { data } = client.auth.onAuthStateChange((_event, session) => onChange(accountOf(session?.user)));
      return () => data.subscription.unsubscribe();
    },

    async sendLink(email, returnTo) {
      const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: returnTo, shouldCreateUser: true } });
      if (error) throw sendingRefusal(error);
    },

    async signOut() {
      // This device only: other devices the person is signed in on stay as they are.
      // The session is removed from this browser first; an error only means the
      // server could not be told to forget it.
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw refusal(error);
    },
  };
}
