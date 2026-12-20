/**
 * @vitest-environment happy-dom
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { sampleData } from '../data/sample';
import { Refusal, type Row, type Store } from '../lib/backend';
import { UI } from '../lib/i18n';
import { LanguageProvider } from '../lib/i18n';
import { GroveHome } from './GroveHome';

const CODE = 'aaaaaaaa-bbbbbbbb-cccccccc-dddddddd';
const BAD = '00000000-00000000-00000000-00000000';

afterEach(() => {
  document.body.innerHTML = '';
});

function home(call: Store['call'], onReload = async () => sampleData()) {
  const store: Store = {
    rows: async () => [],
    call,
    change: async () => false,
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => {
    root.render(
      <LanguageProvider>
        <GroveHome
          backend={store}
          account={{ id: 'u1', email: 'arjun@example.com' }}
          data={sampleData()}
          theme="device"
          onTheme={() => undefined}
          onSignOut={() => undefined}
          onReload={onReload}
        />
      </LanguageProvider>,
    );
  });
  return { host, root };
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const text = (host: HTMLElement) => (host.textContent ?? '').replace(/\s+/g, ' ');

describe('joining a family from home', () => {
  it('offers the code on the home page of an account that already has trees', async () => {
    const { host } = home(async () => []);
    await flush();
    expect(text(host)).toContain(UI.joinFamilyWithCode.en);
    expect(text(host)).toContain('Sharma');
    expect(text(host)).not.toContain(UI.invitationCodeLabel.en);
  });

  it('checks a valid code with the same form, joins, and does not refuse the existing tree', async () => {
    const seen: string[] = [];
    let reloaded = 0;
    const { host } = home(async (fn, args) => {
      seen.push(fn);
      if (fn === 'preview_invitation') {
        return [{ profile_given: 'Advik', profile_surname: 'Sharma', invited_by_given: 'Rohit', expires_at: '2026-12-27T00:00:00.000Z' }];
      }
      if (fn === 'redeem_invitation') {
        expect(args.code).toBe(CODE);
        return [{ status: 'claimed', profile_id: 'advik' }];
      }
      return [];
    }, async () => {
      reloaded += 1;
      return sampleData();
    });
    const open = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes(UI.joinFamilyWithCode.en));
    expect(open).toBeTruthy();
    await act(async () => {
      open!.click();
    });
    expect(text(host)).toContain(UI.invitationCodeLabel.en);
    expect(text(host)).toContain(UI.checkCode.en);
    expect(text(host)).toContain(UI.joinKeepsTrees.en);
    const field = host.querySelector('input[name="code"]') as HTMLInputElement;
    const form = field.form!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(field, CODE);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => {
      form.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(text(host)).toContain('This invitation is for Advik Sharma');
    const yes = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes('Yes, I am Advik'));
    expect(yes).toBeTruthy();
    await act(async () => {
      yes!.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(seen).toContain('preview_invitation');
    expect(seen).toContain('redeem_invitation');
    expect(reloaded).toBe(1);
  });

  it('shows the existing error when the code does not work', async () => {
    const { host } = home(async (fn) => {
      if (fn === 'preview_invitation') throw new Refusal('42501', 'This invitation cannot be used.');
      return [] as Row[];
    });
    const open = [...host.querySelectorAll('button')].find((button) => button.textContent?.includes(UI.joinFamilyWithCode.en))!;
    await act(async () => {
      open.click();
    });
    const field = host.querySelector('input[name="code"]') as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      set.call(field, BAD);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      field.form!.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(text(host)).toContain(UI.refuseCode.en);
  });
});
