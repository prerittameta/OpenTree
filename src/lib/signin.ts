/**
 * Signing in with a link sent by email: which screen to show, and what to say when
 * something goes wrong. It holds no secrets. The session itself is kept by the backend.
 */
import { Refusal, type Account, type Backend } from './backend';

export type SignInState =
  /** Looking for a session kept from last time, or finishing a sign-in from a link. */
  | { step: 'starting' }
  | { step: 'out'; problem?: string }
  | { step: 'sending'; email: string }
  /** A link has gone out. `at` is when, in milliseconds. */
  | { step: 'sent'; email: string; at: number; problem?: string; again?: boolean }
  | { step: 'in'; account: Account };

/** The built-in email service sends only a few sign-in emails an hour, so one address is not asked for twice in a minute. */
export const RESEND_AFTER = 60_000;
/** A link works for an hour. After that the "check your email" screen is no longer worth coming back to. */
export const LINK_LIFE = 60 * 60_000;

const SENT_KEY = 'open-tree:link-sent';

export const SIGN_IN_WORDS = {
  email: 'Write your email address, like name@example.com.',
  justSent: 'A link was sent to this address a moment ago. Wait a minute before asking for another.',
  tooMany: 'Too many sign-in emails have gone out in the last hour. Wait a while, then try again.',
  unauthorised:
    'This Open Tree can only send sign-in emails to the people who run it for now. Ask whoever set it up to add your email address.',
  network: 'Could not reach the server. Check your connection and try again.',
  deadLink: 'That link has expired or was already used. Ask for a new one.',
  unusable: 'That link could not be used to sign in. Ask for a new one.',
  elsewhere: 'That link was opened in a different browser from the one that asked for it. Ask for a new link here, and open it in this browser.',
  other: 'The link could not be sent. Try again in a little while.',
  signedOutUnconfirmed: 'You are signed out on this device. The server could not be reached to confirm it.',
};

function problemFor(error: unknown): string {
  if (error instanceof Refusal) {
    if (error.code === 'rate') return /\d+ seconds/.test(error.message) ? SIGN_IN_WORDS.justSent : SIGN_IN_WORDS.tooMany;
    if (error.code === 'unauthorised') return SIGN_IN_WORDS.unauthorised;
    if (error.code === 'network') return SIGN_IN_WORDS.network;
    if (error.code === 'email') return SIGN_IN_WORDS.email;
    if (error.code === 'link') return SIGN_IN_WORDS.deadLink;
    if (error.code === 'elsewhere') return SIGN_IN_WORDS.elsewhere;
    if (error.code === 'unusable') return SIGN_IN_WORDS.unusable;
  }
  return SIGN_IN_WORDS.other;
}

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

type Memory = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SignIn {
  get(): SignInState;
  subscribe(listener: () => void): () => void;
  /** Finds out whether someone is signed in and starts watching for changes. Returns a function that stops watching. */
  start(): () => void;
  /** Asks for a link to be sent. */
  send(email: string): Promise<void>;
  /** Back to the form, to type another address. */
  startOver(): void;
  signOut(): Promise<void>;
}

export interface SignInOptions {
  /** Where the link in the email comes back to. */
  returnTo: string;
  /** Remembers that a link was sent, so a reload does not ask for another. */
  memory?: Memory;
  now?: () => number;
}

export function createSignIn(backend: Backend, { returnTo, memory, now = Date.now }: SignInOptions): SignIn {
  let state: SignInState = { step: 'starting' };
  const listeners = new Set<() => void>();
  const set = (next: SignInState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const remember = (sent: { email: string; at: number } | null) => {
    try {
      if (sent) memory?.setItem(SENT_KEY, JSON.stringify(sent));
      else memory?.removeItem(SENT_KEY);
    } catch {
      // A browser that refuses storage only loses the "check your email" screen on a reload.
    }
  };
  const remembered = (): { email: string; at: number } | null => {
    try {
      const sent = JSON.parse(memory?.getItem(SENT_KEY) ?? 'null') as { email?: unknown; at?: unknown } | null;
      if (sent && typeof sent.email === 'string' && typeof sent.at === 'number' && now() - sent.at < LINK_LIFE) return { email: sent.email, at: sent.at };
    } catch {
      // Unreadable: as if no link had been sent.
    }
    return null;
  };

  const arrived = (account: Account | null) => {
    if (account) {
      remember(null);
      if (state.step !== 'in' || state.account.id !== account.id) set({ step: 'in', account });
    } else if (state.step === 'in') {
      set({ step: 'out' });
    }
  };

  return {
    get: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      let stopped = false;
      const stopWatching = backend.watch((account) => {
        // The first answer comes from account() below, so that a dead link is not missed.
        if (!stopped && state.step !== 'starting') arrived(account);
      });
      backend.account().then(
        (account) => {
          if (stopped) return;
          const sent = remembered();
          if (account) arrived(account);
          else if (sent) set({ step: 'sent', ...sent });
          else set({ step: 'out' });
        },
        (error) => {
          if (!stopped) set({ step: 'out', problem: problemFor(error) });
        },
      );
      return () => {
        stopped = true;
        stopWatching();
      };
    },

    async send(email) {
      const address = email.trim();
      const before = state;
      if (before.step === 'sending' || before.step === 'in') return;
      if (!looksLikeEmail(address)) return set({ step: 'out', problem: SIGN_IN_WORDS.email });
      const again = before.step === 'sent' && before.email === address;
      if (again && now() - before.at < RESEND_AFTER) return set({ ...before, problem: SIGN_IN_WORDS.justSent });

      set(again ? { ...before, problem: undefined, again: true } : { step: 'sending', email: address });
      try {
        await backend.sendLink(address, returnTo);
        const sent = { email: address, at: now() };
        remember(sent);
        if (state.step !== 'in') set({ step: 'sent', ...sent });
      } catch (error) {
        if (state.step === 'in') return;
        set(again ? { ...before, problem: problemFor(error) } : { step: 'out', problem: problemFor(error) });
      }
    },

    startOver() {
      if (state.step === 'in') return;
      remember(null);
      set({ step: 'out' });
    },

    async signOut() {
      if (state.step !== 'in') return;
      try {
        await backend.signOut();
        set({ step: 'out' });
      } catch {
        // The session has left this browser even when the server could not be told.
        // The tree goes from the screen either way: that is what signing out is for.
        set({ step: 'out', problem: SIGN_IN_WORDS.signedOutUnconfirmed });
      }
    },
  };
}
