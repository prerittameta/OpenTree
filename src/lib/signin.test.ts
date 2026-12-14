import { describe, expect, it } from 'vitest';
import { Refusal, type Account, type Backend } from './backend';
import { LINK_LIFE, RESEND_AFTER, SIGN_IN_WORDS, createSignIn, looksLikeEmail } from './signin';

const arjun: Account = { id: 'account-1', email: 'arjun@example.com' };

/** A stand-in for the server's sign-in: remembers what was asked of it and answers as told. */
function fakeBackend(start: { account?: Account | null; deadLink?: boolean } = {}) {
  const watchers = new Set<(account: Account | null) => void>();
  const fake = {
    sent: [] as { email: string; returnTo: string }[],
    left: [] as string[],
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
    signInWithGoogle: async (returnTo) => {
      if (fake.failWith) throw fake.failWith;
      fake.left.push(returnTo);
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

  it('asks for the return address when it sends, so a page chosen since then is used', async () => {
    const { backend, fake } = fakeBackend();
    let page = 'http://localhost:5184/home';
    const signIn = createSignIn(backend, { returnTo: () => page, now: () => 1_000_000 });
    signIn.start();
    await settle();
    page = 'http://localhost:5184/tree/abc';
    await signIn.send('arjun@example.com');
    await signIn.google();
    expect(fake.sent).toEqual([{ email: 'arjun@example.com', returnTo: 'http://localhost:5184/tree/abc' }]);
    expect(fake.left).toEqual(['http://localhost:5184/tree/abc']);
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

describe('signing in with Google', () => {
  it('leaves for Google from the one screen, asking to come back to the address from redirect.ts', async () => {
    const { signIn, fake, seen } = await started();
    await signIn.google();
    expect(fake.left).toEqual(['http://localhost:5184/']);
    // The page is on its way: the screen stays as it is, with the buttons switched off.
    expect(signIn.get()).toEqual({ step: 'leaving' });
    expect(seen).toEqual(['out', 'leaving']);
    // Nothing more is started from that screen meanwhile.
    await signIn.google();
    await signIn.send('arjun@example.com');
    expect(fake.left).toHaveLength(1);
    expect(fake.sent).toEqual([]);
  });

  it('opens straight into the tree on return, the first time and the second', async () => {
    const kept = memory();
    const first = await started({}, kept);
    await first.signIn.google();
    first.stop();
    const returned = await started({ account: { ...arjun, google: { given: 'Arjun', surname: 'Sharma' } } }, kept);
    expect(returned.signIn.get()).toMatchObject({ step: 'in', account: { id: arjun.id } });
    // The note of having left is used up.
    expect(kept.held.size).toBe(0);
    const again = await started({ account: arjun }, kept);
    expect(again.signIn.get()).toEqual({ step: 'in', account: arjun });
  });

  it('says plainly when Google sign-in is not switched on, and when the server cannot be reached', async () => {
    const cases: [Refusal, string][] = [
      [new Refusal('google-off', 'off'), SIGN_IN_WORDS.googleOff],
      [new Refusal('network', 'Failed to fetch'), SIGN_IN_WORDS.network],
      [new Refusal('unexpected_failure', 'boom'), SIGN_IN_WORDS.googleOther],
    ];
    for (const [refusal, words] of cases) {
      const { signIn, fake, kept } = await started();
      fake.failWith = refusal;
      await signIn.google();
      expect(signIn.get()).toEqual({ step: 'out', problem: words, where: 'google' });
      expect(kept.held.size).toBe(0);
    }
  });

  it('goes quietly back to the form when the person closes the Google tab of the Android app', async () => {
    const { signIn, fake } = await started();
    fake.failWith = new Refusal('cancelled', 'closed');
    await signIn.google();
    expect(signIn.get()).toEqual({ step: 'out' });
  });

  it('explains a Google sign-in that was cancelled or did not finish, in Google’s terms rather than the email link’s', async () => {
    const kept = memory();
    const left = await started({}, kept);
    await left.signIn.google();
    left.stop();

    const { backend } = fakeBackend();
    for (const code of ['link', 'elsewhere', 'unusable']) {
      kept.setItem('open-tree:google-left', '1000000');
      backend.account = () => Promise.reject(new Refusal(code, 'x'));
      const back = createSignIn(backend, { returnTo: 'http://localhost:5184/', memory: kept, now: () => 1_000_000 });
      back.start();
      await settle();
      expect(back.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.googleUnfinished, where: 'google' });
    }

    // The same failure with no trip to Google behind it is the email link's.
    const plain = createSignIn(backend, { returnTo: 'http://localhost:5184/', memory: memory(), now: () => 1_000_000 });
    backend.account = () => Promise.reject(new Refusal('link', 'x'));
    plain.start();
    await settle();
    expect(plain.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.deadLink });
  });

  it('forgets a trip to Google that nobody came back from', async () => {
    const kept = memory();
    kept.setItem('open-tree:google-left', String(1_000_000 - 31 * 60_000));
    const { backend } = fakeBackend();
    backend.account = () => Promise.reject(new Refusal('link', 'x'));
    const signIn = createSignIn(backend, { returnTo: 'http://localhost:5184/', memory: kept, now: () => 1_000_000 });
    signIn.start();
    await settle();
    expect(signIn.get()).toEqual({ step: 'out', problem: SIGN_IN_WORDS.deadLink });
  });

  it('comes back to the screen when the browser’s back button returns to a page that was leaving', async () => {
    const { signIn, kept } = await started();
    await signIn.google();
    signIn.cameBack();
    expect(signIn.get()).toEqual({ step: 'out' });
    expect(kept.held.size).toBe(0);
    await signIn.google();
    expect(signIn.get()).toEqual({ step: 'leaving' });
  });
});
