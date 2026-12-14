/**
 * The browser's side of the practice mode: the same screens, talking to the
 * practice database in the dev server instead of the hosted project. No email is
 * sent; the "check your email" screen offers to open the link instead.
 * See practiceServer.ts.
 */
import { Refusal, type Account, type Backend } from '../lib/backend';
import type { PracticeReply, PracticeRequest } from './practiceServer';

const KEY = 'open-tree:practice-account';

/** A picture drawn here, so that practice mode needs no network. */
function practicePicture(): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 240;
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = 'teal';
  draw.fillRect(0, 0, 240, 240);
  draw.fillStyle = 'wheat';
  draw.beginPath();
  draw.arc(120, 92, 46, 0, Math.PI * 2);
  draw.fill();
  draw.beginPath();
  draw.ellipse(120, 250, 90, 100, 0, 0, Math.PI * 2);
  draw.fill();
  return canvas.toDataURL('image/png');
}

export function practiceBackend(): Backend {
  const listeners = new Set<(account: Account | null) => void>();

  const current = (): Account | null => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Account | null;
    } catch {
      return null;
    }
  };
  const become = (account: Account | null) => {
    if (account) localStorage.setItem(KEY, JSON.stringify(account));
    else localStorage.removeItem(KEY);
    for (const listener of listeners) listener(account);
  };

  const ask = async (request: PracticeRequest): Promise<unknown> => {
    let reply: PracticeReply;
    try {
      const response = await fetch('/__practice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
      reply = (await response.json()) as PracticeReply;
    } catch (error) {
      throw new Refusal('network', String(error));
    }
    if (!reply.ok) throw new Refusal(reply.code, reply.message);
    return reply.data;
  };
  const asMe = (op: PracticeRequest['op'], args: unknown[]) => ask({ op, as: current()?.id, args });

  return {
    account: async () => current(),
    watch(onChange) {
      listeners.add(onChange);
      const onStorage = (e: StorageEvent) => {
        if (e.key === KEY) onChange(current());
      };
      window.addEventListener('storage', onStorage);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener('storage', onStorage);
      };
    },
    sendLink: async () => undefined,
    // Stands in for Google: signs in as a made-up relative who has a name and a picture there, in no tree yet.
    signInWithGoogle: async () => become({ id: 'practice-google-kavya', email: 'kavya.rao@example.com', google: { given: 'Kavya', surname: 'Rao', photoUrl: practicePicture() } }),
    openPracticeLink: async (email) => become((await ask({ op: 'account', email })) as Account),
    signOut: async () => become(null),

    rows: (...args) => asMe('rows', args) as ReturnType<Backend['rows']>,
    call: (...args) => asMe('call', args),
    change: (...args) => asMe('change', args) as Promise<boolean>,
  };
}
