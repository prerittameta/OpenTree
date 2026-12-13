import { describe, expect, it } from 'vitest';
import { Refusal, type Account, type Backend } from './backend';
import { LINK_LIFE, RESEND_AFTER, SIGN_IN_WORDS, createSignIn, looksLikeEmail } from './signin';

const arjun: Account = { id: 'account-1', email: 'arjun@example.com' };

/** A stand-in for the server's sign-in: remembers what was asked of it and answers as told. */
function fakeBackend(start: { account?: Account | null; deadLink?: boolean } = {}) {
  const watchers = new Set<(account: Account | null) => void>();
  const fake = {
    sent: [] as { email: string; returnTo: string }[],
    signedOut: 0,
    /** What the next request for a link, or to sign out, fails with. */
    failWith: null as Refusal | null,
    /** Someone signed in or out, here or in another tab. */
    announce(account: Account | null) {
      for (const watcher of watchers) watcher(account);
    },
    watching: () => watchers.size,
  };
  const never = () => Promise.reject(new Error('not used here'));
  const backend: Backend = {
    account: async () => {
      if (start.deadLink) throw new Refusal('link', 'Email link is invalid or has expired');
      return start.account ?? null;
    },
    watch(onChange) {
      watchers.add(onChange);
      return () => watchers.delete(onChange);
    },
    sendLink: async (email, returnTo) => {
      if (fake.failWith) throw fake.failWith;
      fake.sent.push({ email, returnTo });
    },
    signOut: async () => {
      if (fake.failWith) throw fake.failWith;
      fake.signedOut++;
      fake.announce(null);
    },
    rows: never,
    call: never,
    change: never,
  };
  return { backend, fake };
}

function memory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return { held, getItem: (k) => held.get(k) ?? null, setItem: (k, v) => void held.set(k, v), removeItem: (k) => void held.delete(k) };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function started(start: Parameters<typeof fakeBackend>[0] = {}, kept = memory()) {
  const { backend, fake } = fakeBackend(start);
  const clock = { now: 1_000_000 };
  const signIn = createSignIn(backend, { returnTo: 'http://localhost:5184/', memory: kept, now: () => clock.now });
  const seen: string[] = [];
  signIn.subscribe(() => seen.push(signIn.get().step));
  const stop = signIn.start();
  await settle();
  return { signIn, fake, clock, seen, stop, kept };
}

describe('signing in with a link', () => {
  it('starts on the sign-in screen when nobody is signed in', async () => {
    const { signIn } = await started();
    expect(signIn.get()).toEqual({ step: 'out' });
  });

  it('opens straight into the tree when a session was kept from last time', async () => {
    const { signIn } = await started({ account: arjun });
    expect(signIn.get()).toEqual({ step: 'in', account: arjun });
  });

  it('sends one link and then asks the person to check their email', async () => {
    const { signIn, fake, seen, kept } = await started();
    await signIn.send('  arjun@example.com ');
    expect(fake.sent).toEqual([{ email: 'arjun@example.com', returnTo: 'http://localhost:5184/' }]);
    expect(signIn.get()).toEqual({ step: 'sent', email: 'arjun@example.com', at: 1_000_000 });
    expect(seen).toEqual(['out', 'sending', 'sent']);
    expect(kept.held.size).toBe(1);
  });

  it('asks for a real address before anything is sent', async () => {
    const { signIn, fake } = await started();
    await signIn.send('arjun at example');
    expect(signIn.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.email });
    expect(fake.sent).toEqual([]);
    expect(looksLikeEmail('a@b.co')).toBe(true);
    expect(looksLikeEmail('a@b')).toBe(false);
  });

  it('does not ask for a second email within a minute, and does after it', async () => {
    const { signIn, fake, clock } = await started();
    await signIn.send('arjun@example.com');
    clock.now += RESEND_AFTER - 1;
    await signIn.send('arjun@example.com');
    expect(fake.sent).toHaveLength(1);
    expect(signIn.get()).toMatchObject({ step: 'sent', problem: SIGN_IN_WORDS.justSent });

    clock.now += 1;
    await signIn.send('arjun@example.com');
    expect(fake.sent).toHaveLength(2);
    expect(signIn.get()).toEqual({ step: 'sent', email: 'arjun@example.com', at: clock.now });
  });

  it('comes back to "check your email" after a reload instead of asking again, until the link has run out', async () => {
    const kept = memory();
    const first = await started({}, kept);
    await first.signIn.send('arjun@example.com');

    const reloaded = await started({}, kept);
    expect(reloaded.signIn.get()).toEqual({ step: 'sent', email: 'arjun@example.com', at: 1_000_000 });
    expect(reloaded.fake.sent).toEqual([]);

    kept.setItem('open-tree:link-sent', JSON.stringify({ email: 'arjun@example.com', at: 1_000_000 - LINK_LIFE }));
    expect((await started({}, kept)).signIn.get()).toEqual({ step: 'out' });
  });

  it('signs in when the link is opened, here or in another tab, and forgets the link', async () => {
    const { signIn, fake, kept } = await started();
    await signIn.send('arjun@example.com');
    fake.announce(arjun);
    expect(signIn.get()).toEqual({ step: 'in', account: arjun });
    expect(kept.held.size).toBe(0);
  });

  it('says so plainly when the server will not send', async () => {
    const cases: [Refusal, string][] = [
      [new Refusal('rate', 'email rate limit exceeded'), SIGN_IN_WORDS.tooMany],
      [new Refusal('rate', 'For security purposes, you can only request this after 37 seconds.'), SIGN_IN_WORDS.justSent],
      [new Refusal('unauthorised', 'Email address not authorized'), SIGN_IN_WORDS.unauthorised],
      [new Refusal('network', 'TypeError: Failed to fetch'), SIGN_IN_WORDS.network],
      [new Refusal('email', 'Email address is invalid'), SIGN_IN_WORDS.email],
      [new Refusal('unexpected_failure', 'Error sending magic link email'), SIGN_IN_WORDS.other],
    ];
    for (const [refusal, words] of cases) {
      const { signIn, fake, kept } = await started();
      fake.failWith = refusal;
      await signIn.send('arjun@example.com');
      expect(signIn.get()).toEqual({ step: 'out', problem: words });
      expect(kept.held.size).toBe(0);
    }
  });

  it('keeps the "check your email" screen when sending again fails', async () => {
    const { signIn, fake, clock } = await started();
    await signIn.send('arjun@example.com');
    clock.now += RESEND_AFTER;
    fake.failWith = new Refusal('rate', 'email rate limit exceeded');
    await signIn.send('arjun@example.com');
    expect(signIn.get()).toEqual({ step: 'sent', email: 'arjun@example.com', at: 1_000_000, problem: SIGN_IN_WORDS.tooMany });
  });

  it('explains a link that has expired or was used already, and one opened in another browser', async () => {
    const { signIn } = await started({ deadLink: true });
    expect(signIn.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.deadLink });

    const { backend } = fakeBackend();
    backend.account = () => Promise.reject(new Refusal('elsewhere', 'The link was opened in another browser.'));
    const other = createSignIn(backend, { returnTo: 'http://localhost:5184/' });
    other.start();
    await settle();
    expect(other.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.elsewhere });

    backend.account = () => Promise.reject(new Refusal('unusable', 'The address carried a session, which is not accepted.'));
    const carried = createSignIn(backend, { returnTo: 'http://localhost:5184/' });
    carried.start();
    await settle();
    expect(carried.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.unusable });
  });

  it('lets the person type a different address', async () => {
    const { signIn, kept } = await started();
    await signIn.send('arjun@example.com');
    signIn.startOver();
    expect(signIn.get()).toEqual({ step: 'out' });
    expect(kept.held.size).toBe(0);
  });

  it('signs out, here and when another tab does', async () => {
    const one = await started({ account: arjun });
    await one.signIn.signOut();
    expect(one.fake.signedOut).toBe(1);
    expect(one.signIn.get()).toEqual({ step: 'out' });

    const two = await started({ account: arjun });
    two.fake.announce(null);
    expect(two.signIn.get()).toEqual({ step: 'out' });
  });

  it('takes the tree off the screen even when signing out cannot reach the server', async () => {
    const { signIn, fake } = await started({ account: arjun });
    fake.failWith = new Refusal('network', 'TypeError: Failed to fetch');
    await signIn.signOut();
    expect(signIn.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.signedOutUnconfirmed });
  });

  it('does not reload the tree each time the session is renewed', async () => {
    const { signIn, fake, seen } = await started({ account: arjun });
    const before = signIn.get();
    fake.announce({ ...arjun });
    fake.announce({ ...arjun });
    expect(signIn.get()).toBe(before);
    expect(seen).toEqual(['in']);
  });

  it('stops listening when the screen goes away', async () => {
    const { fake, stop, signIn } = await started();
    expect(fake.watching()).toBe(1);
    stop();
    expect(fake.watching()).toBe(0);
    fake.announce(arjun);
    expect(signIn.get()).toEqual({ step: 'out' });
  });
});
