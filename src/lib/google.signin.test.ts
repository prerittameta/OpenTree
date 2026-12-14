/**
 * Signing in with Google, and with an emailed link, against a stand-in for the project's
 * sign-in service that follows its rules: a one-time code tied to a key the browser kept
 * (PKCE), accounts told apart by who Google says the person is, a session handed over once.
 * Nothing here reaches a network, and Google itself is not involved: the stand-in plays the
 * return from Google by putting a code in the address.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Refusal, type Account, type Backend } from './backend';
import { connect } from './connect';
import { SUPABASE_URL } from './supabase';

const APP = 'http://localhost:5187/';
const urlSafe = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64 = (text: string) => urlSafe(new TextEncoder().encode(text));
const fingerprint = async (key: string) => urlSafe(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));

interface Person {
  /** Who Google says this is: the same person is the same account, whatever device they use. */
  sub: string;
  email: string;
  name: string;
  picture: string;
}
const kavya: Person = { sub: 'google-1', email: 'kavya@example.com', name: 'Kavya Rao', picture: 'https://lh3.googleusercontent.com/a/kavya=s96-c' };
const dev: Person = { sub: 'google-2', email: 'dev@example.com', name: 'Dev Rao', picture: 'https://lh3.googleusercontent.com/a/dev=s96-c' };

/** The project's sign-in service. */
function authServer() {
  const users = new Map<string, { id: string; email: string; identities: unknown[] }>();
  const codes = new Map<string, { challenge: string; user: { id: string } }>();
  const refreshTokens = new Map<string, { id: string }>();
  const log = {
    created: 0,
    pkceExchanges: 0,
    refreshes: 0,
    logouts: [] as string[],
    otps: [] as { email: string; challenge: string; redirectTo: string }[],
    googleEnabled: true,
  };
  let issued = 0;

  const userFor = (person: Person, provider: 'google' | 'email') => {
    let user = users.get(person.email);
    if (!user) {
      user = { id: `account-${users.size + 1}`, email: person.email, identities: [] };
      users.set(person.email, user);
      log.created++;
    }
    if (provider === 'google' && !user.identities.some((i) => (i as { provider: string }).provider === 'google')) {
      user.identities.push({
        provider: 'google',
        identity_data: { sub: person.sub, email: person.email, full_name: person.name, avatar_url: person.picture, email_verified: true, iss: 'https://accounts.google.com' },
      });
    }
    return user;
  };

  const session = (user: { id: string; email: string; identities: unknown[] }, google: boolean) => {
    const now = Math.floor(Date.now() / 1000);
    const refresh = `refresh-${++issued}`;
    refreshTokens.set(refresh, { id: user.id });
    return {
      access_token: `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ sub: user.id, email: user.email, exp: now + 3600, aud: 'authenticated', role: 'authenticated' }))}.sig`,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: refresh,
      user: { id: user.id, email: user.email, aud: 'authenticated', identities: user.identities, app_metadata: {}, user_metadata: {} },
      ...(google ? { provider_token: 'google-access-token', provider_refresh_token: 'google-refresh-token' } : {}),
    };
  };

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  return {
    log,
    users,
    /** Google has signed this person in and sends the browser back with a code. Returns the address the browser lands on. */
    returnFromGoogle(person: Person, authorize: URL): string {
      const redirectTo = authorize.searchParams.get('redirect_to')!;
      const code = `one-time-${++issued}`;
      codes.set(code, { challenge: authorize.searchParams.get('code_challenge')!, user: { ...userFor(person, 'google') } });
      return `${redirectTo}?code=${code}`;
    },
    /** The person opens the link in their email. */
    openEmailLink(person: Person): string {
      const sent = log.otps.at(-1)!;
      const code = `one-time-${++issued}`;
      codes.set(code, { challenge: sent.challenge, user: { ...userFor(person, 'email') } });
      return `${sent.redirectTo}?code=${code}`;
    },
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      if (url.pathname === '/auth/v1/settings') return json({ external: { google: log.googleEnabled, email: true } });
      if (url.pathname === '/auth/v1/otp') {
        log.otps.push({ email: body.email, challenge: body.code_challenge, redirectTo: url.searchParams.get('redirect_to') ?? '' });
        return json({});
      }
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
        const code = codes.get(body.auth_code);
        const challenge = await fingerprint(String(body.code_verifier));
        if (!code || code.challenge !== challenge) return json({ code: 400, error_code: 'flow_state_not_found', msg: 'invalid flow state, no valid flow state found' }, 404);
        codes.delete(body.auth_code);
        log.pkceExchanges++;
        const user = [...users.values()].find((u) => u.id === code.user.id)!;
        return json(session(user, user.identities.length > 0));
      }
      if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
        log.refreshes++;
        const held = refreshTokens.get(body.refresh_token);
        if (!held) return json({ code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 400);
        return json(session([...users.values()].find((u) => u.id === held.id)!, false));
      }
      if (url.pathname === '/auth/v1/user') return json({ message: 'not used' }, 401);
      if (url.pathname === '/auth/v1/logout') {
        log.logouts.push(url.searchParams.get('scope') ?? '');
        return new Response(null, { status: 204 });
      }
      return json({ msg: `unexpected ${url.pathname}` }, 500);
    }),
  };
}

/** The browser: an address bar, its history, local and tab storage. A new page load starts from `load`. */
function browser() {
  const local = new Map<string, string>();
  const tab = new Map<string, string>();
  const storage = (held: Map<string, string>): Storage =>
    ({
      getItem: (k: string) => held.get(k) ?? null,
      setItem: (k: string, v: string) => void held.set(k, v),
      removeItem: (k: string) => void held.delete(k),
      clear: () => held.clear(),
      key: (i: number) => [...held.keys()][i] ?? null,
      get length() {
        return held.size;
      },
    }) as Storage;

  const seen: string[] = [];
  const left: string[] = [];
  const page = { href: APP };
  const location = {
    get href() {
      return page.href;
    },
    set href(next: string) {
      page.href = next;
    },
    get origin() {
      return new URL(page.href).origin;
    },
    get pathname() {
      return new URL(page.href).pathname;
    },
    get search() {
      return new URL(page.href).search;
    },
    get hash() {
      return new URL(page.href).hash;
    },
    set hash(value: string) {
      const url = new URL(page.href);
      url.hash = value;
      page.href = url.toString();
    },
    assign: (url: string) => void left.push(url),
  };
  const history = {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string) => {
      page.href = new URL(url, page.href).toString();
      seen.push(page.href);
    },
  };
  const localStorage = storage(local);
  const sessionStorage = storage(tab);
  vi.stubGlobal('window', { location, history, localStorage, sessionStorage, addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} });

  return {
    local,
    /** Every address the app put in the address bar. */
    seen,
    /** Where the page tried to go. */
    left,
    now: () => page.href,
    /** The browser lands on an address and the app opens. */
    async open(href: string): Promise<{ backend: Backend; account: Account | null; problem?: Refusal }> {
      page.href = href;
      const backend = await connect();
      try {
        return { backend, account: await backend.account() };
      } catch (error) {
        return { backend, account: null, problem: error as Refusal };
      }
    },
  };
}

let server: ReturnType<typeof authServer>;
let tabs: ReturnType<typeof browser>;

beforeEach(() => {
  server = authServer();
  vi.stubGlobal('fetch', server.fetch);
  tabs = browser();
});
afterEach(() => vi.unstubAllGlobals());

const TOKEN_WORDS = /access_token|refresh_token|provider_token|token_type|expires_in|[?&#]code=|one-time/;

/** Presses "Continue with Google", lets Google sign `person` in, and lands back in the app. */
async function viaGoogle(person: Person) {
  const first = await tabs.open(APP);
  await first.backend.signInWithGoogle(APP);
  const back = server.returnFromGoogle(person, new URL(tabs.left.at(-1)!));
  return tabs.open(back);
}

describe('leaving for Google', () => {
  it('asks the project to sign in with Google, with a key for the return and the plain scopes', async () => {
    const { backend } = await tabs.open(APP);
    await backend.signInWithGoogle(APP);

    expect(tabs.left).toHaveLength(1);
    const away = new URL(tabs.left[0]);
    expect(away.origin).toBe(new URL(SUPABASE_URL).origin);
    expect(away.pathname).toBe('/auth/v1/authorize');
    expect(away.searchParams.get('provider')).toBe('google');
    expect(away.searchParams.get('redirect_to')).toBe(APP);
    // The code flow: Google gets a fingerprint of a key that stays in this browser.
    expect(away.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(away.searchParams.get('code_challenge_method')).toBe('s256');
    expect(away.searchParams.get('scopes')).toBeNull();
    expect(away.searchParams.get('prompt')).toBe('select_account');
    // The key itself is not in the address.
    expect(away.href).not.toMatch(/code_verifier/);
    expect(TOKEN_WORDS.test(away.search)).toBe(false);
  });

  it('says so, and goes nowhere, when the project does not offer Google', async () => {
    server.log.googleEnabled = false;
    const { backend } = await tabs.open(APP);
    await expect(backend.signInWithGoogle(APP)).rejects.toMatchObject({ code: 'google-off' });
    expect(tabs.left).toEqual([]);
  });

  it('reports a server that cannot be reached, and goes nowhere', async () => {
    const { backend } = await tabs.open(APP);
    server.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(backend.signInWithGoogle(APP)).rejects.toMatchObject({ code: 'network' });
    expect(tabs.left).toEqual([]);
  });
});

describe('coming back from Google', () => {
  it('the first time creates the account and signs in to it, offering only the name and picture', async () => {
    const { account } = await viaGoogle(kavya);
    expect(server.log.created).toBe(1);
    expect(account).toEqual({
      id: 'account-1',
      email: 'kavya@example.com',
      google: { given: 'Kavya', surname: 'Rao', photoUrl: 'https://lh3.googleusercontent.com/a/kavya=s96-c' },
    });
    expect(server.log.pkceExchanges).toBe(1);
  });

  it('the second time, from another device, signs in to the same account and creates no other', async () => {
    const first = await viaGoogle(kavya);
    // Another browser: nothing kept from the first.
    tabs.local.clear();
    const second = await viaGoogle(kavya);
    expect(second.account?.id).toBe(first.account?.id);
    expect(server.log.created).toBe(1);
    expect(server.users.size).toBe(1);
    // Someone else is another account.
    tabs.local.clear();
    expect((await viaGoogle(dev)).account?.id).toBe('account-2');
  });

  it('leaves no token, session or code in the address bar or in any address the app set', async () => {
    const { account } = await viaGoogle(kavya);
    expect(account).not.toBeNull();
    expect(tabs.now()).toBe(APP);
    expect(tabs.seen.filter((href) => href !== APP).filter((href) => TOKEN_WORDS.test(href))).toEqual([]);
    expect(tabs.now()).not.toMatch(TOKEN_WORDS);
  });

  it('removes the code from the address even when it cannot be used, and does not sign anyone in', async () => {
    // A code that was not asked for from this browser: nothing was kept to go with it.
    const { account, problem } = await tabs.open(`${APP}?code=forged`);
    expect(account).toBeNull();
    expect(problem).toMatchObject({ code: 'elsewhere' });
    expect(tabs.now()).toBe(APP);
  });

  it('turns away a session handed over in the address, and clears it from the address', async () => {
    const { account, problem } = await tabs.open(`${APP}#access_token=stolen&refresh_token=stolen&token_type=bearer&expires_in=3600`);
    expect(account).toBeNull();
    expect(problem).toMatchObject({ code: 'unusable' });
    expect(tabs.now()).toBe(APP);
    expect(tabs.seen.some((href) => /access_token/.test(href))).toBe(false);
  });

  it('turns away a Google sign-in that was cancelled, and clears the address', async () => {
    const { account, problem } = await tabs.open(`${APP}?error=access_denied&error_code=bad_oauth_callback&error_description=Access+denied`);
    expect(account).toBeNull();
    expect(problem).toMatchObject({ code: 'link' });
    expect(tabs.now()).toBe(APP);
  });

  it('keeps nothing of Google but the name and picture, and none of its tokens in the browser', async () => {
    await viaGoogle(kavya);
    const kept = [...tabs.local.entries()];
    const session = kept.find(([key]) => /auth-token$/.test(key));
    expect(session).toBeDefined();
    expect(JSON.stringify(kept)).not.toMatch(/google-access-token|google-refresh-token|provider_token/);
    expect(JSON.parse(session![1]).user.id).toBe('account-1');
  });
});

describe('staying signed in', () => {
  it('survives closing and reopening the browser, with no new sign-in', async () => {
    const first = await viaGoogle(kavya);
    expect(first.account).toMatchObject({ id: 'account-1' });
    const exchanges = server.log.pkceExchanges;

    // The page is gone; local storage is what the browser kept. A new page opens at the plain address.
    const reopened = await tabs.open(APP);
    expect(reopened.account).toEqual(first.account);
    expect(server.log.pkceExchanges).toBe(exchanges);
    expect(server.log.created).toBe(1);
  });

  it('is renewed from the kept session when the access token has run out', async () => {
    await viaGoogle(kavya);
    const key = [...tabs.local.keys()].find((k) => /auth-token$/.test(k))!;
    const old = JSON.parse(tabs.local.get(key)!);
    old.expires_at = Math.floor(Date.now() / 1000) - 10;
    tabs.local.set(key, JSON.stringify(old));
    const reopened = await tabs.open(APP);
    expect(reopened.account?.id).toBe('account-1');
    expect(server.log.refreshes).toBeGreaterThan(0);
  });

  it('an emailed link signs in the same way and is kept the same way', async () => {
    const asking = await tabs.open(APP);
    await asking.backend.sendLink('dev@example.com', APP);
    expect(server.log.otps).toHaveLength(1);
    expect(server.log.otps[0].redirectTo).toBe(APP);

    const arrived = await tabs.open(server.openEmailLink(dev));
    expect(arrived.account).toMatchObject({ id: 'account-1', email: 'dev@example.com' });
    expect(arrived.account?.google).toBeUndefined();
    expect(tabs.now()).toBe(APP);

    const reopened = await tabs.open(APP);
    expect(reopened.account).toEqual(arrived.account);
  });

  it('signing out forgets the session on this device, and the next visit is signed out', async () => {
    const { backend } = await viaGoogle(kavya);
    expect([...tabs.local.keys()].some((k) => /auth-token$/.test(k))).toBe(true);

    await backend.signOut();
    expect(server.log.logouts).toEqual(['local']);
    expect([...tabs.local.keys()].some((k) => /auth-token$/.test(k))).toBe(false);

    const reopened = await tabs.open(APP);
    expect(reopened.account).toBeNull();
    expect(reopened.problem).toBeUndefined();
  });

  it('signs out here even when the server cannot be told', async () => {
    const { backend } = await viaGoogle(kavya);
    server.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await backend.signOut().catch(() => undefined);
    expect([...tabs.local.keys()].some((k) => /auth-token$/.test(k))).toBe(false);
    expect((await tabs.open(APP)).account).toBeNull();
  });
});
