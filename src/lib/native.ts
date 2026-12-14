/**
 * Signing in with Google inside the Android app. Google refuses to sign anyone in
 * inside a web view, so the app opens the sign-in in the phone's own browser tab and
 * the project sends the person back to an address that belongs to the app alone:
 * `app.opentree.family://auth-callback?code=...`. The phone hands that address to the
 * app, which trades the one-time code for the session. The code only works with the key
 * this app kept when it asked, so the address alone signs nobody in.
 *
 * Nothing here touches the phone. The pieces that do (the browser tab, the incoming
 * address) are in supabase.ts and lent to this file.
 */
import { Capacitor } from '@capacitor/core';
import { Refusal } from './backend';

export const NATIVE_SCHEME = 'app.opentree.family';
export const NATIVE_HOST = 'auth-callback';
/**
 * Where the project sends the person back to. It must be listed under Redirect URLs in the
 * project's Authentication settings, exactly as written here.
 */
export const NATIVE_RETURN = `${NATIVE_SCHEME}://${NATIVE_HOST}`;

/** After the browser tab closes, how long the app waits for the address to arrive before taking it as a cancel. */
const CLOSE_GRACE = 1500;

/** True inside the Android app, false in every browser. */
export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export type NativeReturn =
  | { ok: true; code: string }
  /** `foreign`: not the app's own address, so not for this to read. */
  | { ok: false; reason: 'foreign' | 'failed' | 'session' | 'nothing' };

const SESSION = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token'];
const FAILURE = ['error', 'error_code', 'error_description'];

/**
 * What came back to the app. A session in the address is not accepted, as on the web:
 * only a one-time code is, and only without any sign of failure beside it.
 */
export function readNativeReturn(href: string): NativeReturn {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { ok: false, reason: 'foreign' };
  }
  if (url.protocol !== `${NATIVE_SCHEME}:` || url.host !== NATIVE_HOST) return { ok: false, reason: 'foreign' };
  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const has = (names: string[]) => names.some((name) => url.searchParams.has(name) || fragment.has(name));
  if (has(FAILURE)) return { ok: false, reason: 'failed' };
  if (has(SESSION)) return { ok: false, reason: 'session' };
  const code = url.searchParams.get('code') ?? fragment.get('code');
  return code ? { ok: true, code } : { ok: false, reason: 'nothing' };
}

export interface NativeSignIn {
  /** Starts waiting for the person to come back. Resolves once signed in; rejects if the return is unusable or the tab was closed. */
  expect(): Promise<void>;
  /** An address arrived at the app. Any that is not the app's sign-in address is left alone. */
  handle(href: string): Promise<void>;
  /** The browser tab closed. If no address follows at once, the sign-in is taken as cancelled. */
  closed(): void;
}

/** `exchange` trades the one-time code for the session, and throws if it cannot. */
export function createNativeSignIn(exchange: (code: string) => Promise<void>, grace = CLOSE_GRACE): NativeSignIn {
  let waiting: { resolve: () => void; reject: (error: Refusal) => void } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastCode = '';

  const settle = (outcome: 'resolve' | 'reject', error?: Refusal) => {
    clearTimeout(timer);
    const was = waiting;
    waiting = null;
    if (outcome === 'resolve') was?.resolve();
    else was?.reject(error!);
  };

  return {
    expect() {
      clearTimeout(timer);
      lastCode = '';
      return new Promise<void>((resolve, reject) => {
        waiting = { resolve, reject };
      });
    },

    async handle(href) {
      const arrived = readNativeReturn(href);
      if (!arrived.ok && arrived.reason === 'foreign') return;
      clearTimeout(timer);
      if (!arrived.ok) {
        return settle('reject', new Refusal(arrived.reason === 'session' ? 'unusable' : 'link', `The sign-in came back without a usable code (${arrived.reason}).`));
      }
      // The phone can hand the same address over twice; the code works once.
      if (arrived.code === lastCode) return;
      lastCode = arrived.code;
      try {
        await exchange(arrived.code);
        settle('resolve');
      } catch (error) {
        settle('reject', new Refusal('link', String(error)));
      }
    },

    closed() {
      if (!waiting) return;
      clearTimeout(timer);
      timer = setTimeout(() => settle('reject', new Refusal('cancelled', 'The browser tab was closed before the sign-in finished.')), grace);
    },
  };
}
