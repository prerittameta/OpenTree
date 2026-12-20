import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Store } from '../lib/backend';
import { LanguageProvider, UI, type CopyKey } from '../lib/i18n';
import { AskRelative, StartChoices } from './Gate';

const nothing = () => undefined;
const store = {} as Store;

function inLanguage(lang: 'hi' | 'en') {
  vi.stubGlobal('localStorage', { getItem: () => lang, setItem: nothing });
}
afterEach(() => vi.unstubAllGlobals());

const start = () =>
  renderToStaticMarkup(
    <LanguageProvider>
      <StartChoices store={store} account={{ id: 'u1', email: 'nina@example.com' }} claim={null} onStarted={nothing} onRetry={nothing} onSignOut={nothing} onWaiting={nothing} />
    </LanguageProvider>,
  );

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('the page for an account that is nobody in any tree', () => {
  it('asks for the invitation code first, and offers a tree of its own second, in English', () => {
    inLanguage('en');
    const html = start();
    const words = text(html);
    expect(words).toContain('You are signed in');
    expect(words).toContain('nina@example.com');
    expect(words).toContain('Have an invitation code?');
    expect(words).toContain('Is your family already on Open Tree? Ask a relative for a code.');
    expect(words).toContain('Ask a relative to invite me');
    expect(words).toContain('Start my own tree');
    expect(html.indexOf('Have an invitation code?')).toBeLessThan(html.indexOf('Ask a relative to invite me'));
    // The phrase "Start my own tree" also appears inside the invitation message, so the button is matched by its class.
    expect(html.indexOf('Ask a relative to invite me')).toBeLessThan(html.indexOf('class="text-button">Start my own tree'));
    // The old heading is gone, and the form for a tree of its own waits until it is chosen.
    expect(words).not.toContain('Or start a tree of your own');
    expect(html.toLowerCase()).not.toContain('given-name');
  });

  it('is in Hindi, with no English left on it', () => {
    inLanguage('hi');
    const words = text(start());
    for (const key of ['startSignedIn', 'haveCode', 'invitationCodeLabel', 'checkCode', 'askRelativeLine', 'askRelativeButton', 'startOwn', 'lookAgain', 'signOut'] as CopyKey[]) {
      expect(words, key).toContain(UI[key].hi);
    }
    expect(words).toContain('nina@example.com');
    for (const english of ['You are signed in', 'Have an invitation code?', 'Ask a relative', 'Start my own tree', 'Look again', 'Check the code']) {
      expect(words).not.toContain(english);
    }
  });

  it('says in both languages what to send a relative, with the address the account signed in with and nothing else', () => {
    for (const lang of ['en', 'hi'] as const) {
      inLanguage(lang);
      const html = renderToStaticMarkup(
        <LanguageProvider>
          <AskRelative email="nina@example.com" onClose={nothing} />
        </LanguageProvider>,
      );
      const message = UI.askRelativeMessage[lang].replace('{email}', 'nina@example.com');
      expect(text(html)).toContain(message);
      expect(html).toContain(`https://wa.me/?text=${encodeURIComponent(message)}`);
      expect(UI.askRelativeMessage[lang]).toContain('{email}');
    }
  });
});
