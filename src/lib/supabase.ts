/**
 * The hosted project: sign-in by a link sent to an email, and the tree read and
 * changed as whoever is signed in. The project's rules decide what each account
 * may read and change; see docs/database.md.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Arrival } from './arrival';
import { Refusal, type Account, type Backend, type Row, type Store } from './backend';
import { googleDetailsOf } from './google';
import { NATIVE_RETURN, createNativeSignIn, isNativeApp, type NativeSignIn } from './native';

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

/** The browser's local storage, or nothing when the browser refuses it: the session is then kept in memory only. */
function browserStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** The tokens Google hands the project for acting as the person at Google. Open Tree never acts there, so it keeps none. */
const GOOGLE_TOKENS = ['provider_token', 'provider_refresh_token'];

/**
 * Where the session is kept: the browser's local storage, which lasts until the
 * person signs out, minus the tokens that are Google's rather than Open Tree's.
 * `storage` is the browser's own unless a test lends another.
 */
export function sessionStorageWithoutGoogleTokens(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  return {
    getItem: (key: string) => storage.getItem(key),
    removeItem: (key: string) => storage.removeItem(key),
    setItem(key: string, value: string) {
      try {
        const kept = JSON.parse(value) as unknown;
        if (kept && typeof kept === 'object' && GOOGLE_TOKENS.some((name) => name in kept)) {
          for (const name of GOOGLE_TOKENS) delete (kept as Record<string, unknown>)[name];
          value = JSON.stringify(kept);
        }
      } catch {
        // Not a session (the one-time key of a sign-in is plain text): kept as it is.
      }
      storage.setItem(key, value);
    },
  };
}

/** Hands the app's addresses and the closing of the browser tab to `native`, and the address the app was opened with. */
async function listenForReturn(native: NativeSignIn) {
  try {
    const [{ App }, { Browser }] = await Promise.all([import('@capacitor/app'), import('@capacitor/browser')]);
    await App.addListener('appUrlOpen', ({ url }) => {
      // Closing the tab is a courtesy: on some phones it is already gone.
      Browser.close().catch(() => undefined);
      void native.handle(url);
    });
    await Browser.addListener('browserFinished', () => native.closed());
    const launch = await App.getLaunchUrl();
    if (launch?.url) void native.handle(launch.url);
  } catch {
    // Without the listeners the app still works; only the return from Google is lost.
  }
}

/**
 * `arrival` is what the address held when the page opened. By now the address
 * bar holds nothing of it but a one-time code, if there was one.
 */
export function supabaseBackend(arrival: Arrival): Backend {

  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: {
      // The session is kept in this browser's storage so that closing and reopening the
      // browser stays signed in, until the person signs out. It is renewed in the background.
      persistSession: true,
      ...(browserStorage() ? { storage: sessionStorageWithoutGoogleTokens(browserStorage()!) } : {}),
      autoRefreshToken: true,
      detectSessionInUrl: true,
      // The link in the email, and the return from Google, carry a one-time code, not the
      // session, and the code only works in the browser that asked. So neither can sign
      // anyone in to somebody else's account, and no session is ever in an address.
      flowType: 'pkce',
    },
  });
  // In the Android app the return from Google arrives as an address to the app, not a page load.
  const native = createNativeSignIn(async (code) => {
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (error) throw error;
  });
  if (isNativeApp()) void listenForReturn(native);
  const accountOf = (user: { id: string; email?: string; identities?: { provider?: string; identity_data?: unknown }[] | null } | undefined | null): Account | null => {
    if (!user) return null;
    const google = googleDetailsOf(user);
    return { id: user.id, email: user.email ?? '', ...(google ? { google } : {}) };
  };

  return {
    ...supabaseStore(client),

    async account() {
      // Finishes a sign-in from a link, if the page was opened from one.
      let start: Awaited<ReturnType<typeof client.auth.initialize>>;
      let data: Awaited<ReturnType<typeof client.auth.getSession>>['data'];
      let error: Awaited<ReturnType<typeof client.auth.getSession>>['error'];
      try {
        start = await client.auth.initialize();
        ({ data, error } = await client.auth.getSession());
      } finally {
        clearCode();
      }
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

    async signInWithGoogle(returnTo) {
      // The project says which sign-in methods it offers. Asking first means that a project
      // without Google gets a sentence from this app, not a page of the project's own.
      let reply: Response;
      try {
        reply = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, signal: AbortSignal.timeout(10_000) });
      } catch (error) {
        throw new Refusal('network', String(error));
      }
      if (reply.ok) {
        const settings = (await reply.json().catch(() => null)) as { external?: { google?: boolean } } | null;
        if (settings?.external?.google === false) throw new Refusal('google-off', 'Google sign-in is not turned on for this project.');
      }
      // Only the project's own sign-in address is ever navigated to, whatever the client library returns.
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        // `prompt` lets a relative on a shared device pick the right Google account. The scopes stay the default: email and profile.
        options: { redirectTo: isNativeApp() ? NATIVE_RETURN : returnTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
      });
      if (error) throw sendingRefusal(error);
      const target = new URL(data.url);
      if (target.origin !== new URL(SUPABASE_URL).origin || target.pathname !== '/auth/v1/authorize') {
        throw new Refusal('unexpected_failure', 'The sign-in address did not belong to the project.');
      }
      if (isNativeApp()) {
        // Google refuses a web view, so the sign-in runs in the phone's own browser tab and
        // the person comes back through the app's address; the session is then in place.
        const back = native.expect();
        back.catch(() => undefined);
        try {
          const { Browser } = await import('@capacitor/browser');
          await Browser.open({ url: target.toString() });
        } catch (error) {
          throw new Refusal('unexpected_failure', String(error));
        }
        await back;
        return;
      }
      window.location.assign(target.toString());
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
