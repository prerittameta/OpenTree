import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SignIn, SignInState } from '../lib/signin';
import { Landing } from './Landing';

/** A sign-in that is not used: the markup only needs the callbacks the screen closes over. */
function idleSignIn(): SignIn {
  const state: SignInState = { step: 'out' };
  return {
    get: () => state,
    subscribe: () => () => undefined,
    start: () => () => undefined,
    cameBack: () => undefined,
    send: async () => undefined,
    google: async () => undefined,
    startOver: () => undefined,
    signOut: async () => undefined,
  };
}

const page = (signInOpen = false) =>
  renderToStaticMarkup(
    <Landing state={{ step: 'out' }} signIn={idleSignIn()} appearance="light" onTheme={() => undefined} signInOpen={signInOpen} />,
  );

describe('the page before signing in', () => {
  it('shows the landing at /, with the sample family and no sign-in dialog', () => {
    const html = page();
    expect(html).toContain('Your family, on your terms');
    expect(html).toContain('A family tree that knows the names you use.');
    expect(html).toContain('पत्नी / Wife');
    expect(html).toContain('Ramprasad');
    expect(html).not.toContain('role="dialog"');
  });

  it('opens sign-in as a dialog over the page', () => {
    const html = page(true);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Sign in to your family tree');
    expect(html).toContain('Your family, on your terms');
  });
});
