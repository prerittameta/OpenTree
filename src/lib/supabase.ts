/**
 * The hosted project: sign-in by a link sent to an email, and the tree read and
 * changed as whoever is signed in. The project's rules decide what each account
 * may read and change; see docs/database.md.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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

/** What a sign-in link leaves in the address when it has expired or was already used. */
function deadLink(): string | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const query = new URLSearchParams(window.location.search);
  const problem = params.get('error_description') ?? params.get('error') ?? query.get('error_description') ?? query.get('error');
  if (!problem) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return problem;
}

function sendingRefusal(error: ApiError): Refusal {
  const message = error.message ?? '';
  if (UNREACHABLE.test(message)) return new Refusal('network', message);
  if (error.code === 'email_address_not_authorized') return new Refusal('unauthorised', message);
  if (error.status === 429 || /rate_limit/.test(error.code ?? '')) return new Refusal('rate', message);
  if (error.code === 'email_address_invalid' || error.code === 'validation_failed') return new Refusal('email', message);
  return new Refusal(error.code ?? '', message);
}

export function supabaseBackend(): Backend {
  // Read before the client starts: it reads the address too, and says nothing about a dead link.
  const linkProblem = deadLink();

  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      // The session is kept in this browser's storage so that a reload stays signed in,
      // and is renewed in the background. A link signs in whichever browser opens it.
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
    },
  });
  const accountOf = (user: { id: string; email?: string } | undefined | null): Account | null => (user ? { id: user.id, email: user.email ?? '' } : null);

  return {
    ...supabaseStore(client),

    async account() {
      const { data, error } = await client.auth.getSession();
      if (data.session) return accountOf(data.session.user);
      if (linkProblem) throw new Refusal('link', linkProblem);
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
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw refusal(error);
    },
  };
}
