import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { SignIn, SignInState } from '../lib/signin';
import { LanguageProvider } from '../lib/i18n';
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
    <LanguageProvider>
      <Landing state={{ step: 'out' }} signIn={idleSignIn()} theme="light" onTheme={() => undefined} signInOpen={signInOpen} />
    </LanguageProvider>,
  );

describe('the page before signing in', () => {
  it('shows the landing at /, with the sample family and no sign-in dialog', () => {
    const html = page();
    expect(html).toContain('Your family, on your terms');
    expect(html).toContain('Your whole family, in one place.');
    expect(html).toContain('Because &quot;uncle&quot; was never one word.');
    expect(html).toContain('Wife');
    expect(html).toContain('हिन्दी');
    expect(html).not.toContain('पत्नी / Wife');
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
