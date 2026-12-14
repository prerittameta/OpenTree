import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Refusal } from './backend';
import { NATIVE_RETURN, createNativeSignIn, readNativeReturn } from './native';

describe('the return from Google to the Android app', () => {
  it('uses the app scheme and the callback host', () => {
    expect(NATIVE_RETURN).toBe('app.opentree.family://auth-callback');
  });

  it('reads the one-time code', () => {
    expect(readNativeReturn('app.opentree.family://auth-callback?code=abc123')).toEqual({ ok: true, code: 'abc123' });
    expect(readNativeReturn('app.opentree.family://auth-callback/?code=abc123')).toEqual({ ok: true, code: 'abc123' });
  });

  it('rejects a callback without a code', () => {
    expect(readNativeReturn('app.opentree.family://auth-callback')).toEqual({ ok: false, reason: 'nothing' });
    expect(readNativeReturn('app.opentree.family://auth-callback?code=')).toEqual({ ok: false, reason: 'nothing' });
  });

  it('rejects a callback that carries a session instead of a code', () => {
    expect(readNativeReturn('app.opentree.family://auth-callback#access_token=a&refresh_token=b')).toEqual({ ok: false, reason: 'session' });
    expect(readNativeReturn('app.opentree.family://auth-callback?access_token=a&code=abc')).toEqual({ ok: false, reason: 'session' });
  });

  it('rejects a callback that says it failed, even beside a code', () => {
    expect(readNativeReturn('app.opentree.family://auth-callback?error=access_denied&error_description=No')).toEqual({ ok: false, reason: 'failed' });
    expect(readNativeReturn('app.opentree.family://auth-callback?code=abc#error_code=bad_oauth_callback')).toEqual({ ok: false, reason: 'failed' });
  });

  it('leaves other addresses alone', () => {
    for (const href of ['https://opentree.cjprerit.workers.dev/?code=abc', 'app.opentree.family://other?code=abc', 'evil.app://auth-callback?code=abc', 'not an address']) {
      expect(readNativeReturn(href)).toEqual({ ok: false, reason: 'foreign' });
    }
  });
});

describe('finishing the sign-in in the app', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('trades the code for a session and resolves', async () => {
    const exchange = vi.fn().mockResolvedValue(undefined);
    const native = createNativeSignIn(exchange);
    const done = native.expect();
    await native.handle('app.opentree.family://auth-callback?code=abc');
    await expect(done).resolves.toBeUndefined();
    expect(exchange).toHaveBeenCalledExactlyOnceWith('abc');
  });

  it('does not trade the same code twice', async () => {
    const exchange = vi.fn().mockResolvedValue(undefined);
    const native = createNativeSignIn(exchange);
    void native.expect();
    await native.handle('app.opentree.family://auth-callback?code=abc');
    await native.handle('app.opentree.family://auth-callback?code=abc');
    expect(exchange).toHaveBeenCalledTimes(1);
  });

  it('refuses a callback without a session, and trades nothing', async () => {
    const exchange = vi.fn();
    const native = createNativeSignIn(exchange);
    const done = native.expect();
    const refused = expect(done).rejects.toMatchObject({ code: 'link' });
    await native.handle('app.opentree.family://auth-callback');
    await refused;
    expect(exchange).not.toHaveBeenCalled();
  });

  it('refuses a session carried in the address', async () => {
    const exchange = vi.fn();
    const native = createNativeSignIn(exchange);
    const refused = expect(native.expect()).rejects.toMatchObject({ code: 'unusable' });
    await native.handle('app.opentree.family://auth-callback#access_token=a&refresh_token=b');
    await refused;
    expect(exchange).not.toHaveBeenCalled();
  });

  it('refuses when the code is turned down', async () => {
    const native = createNativeSignIn(vi.fn().mockRejectedValue(new Error('invalid flow state')));
    const refused = expect(native.expect()).rejects.toBeInstanceOf(Refusal);
    await native.handle('app.opentree.family://auth-callback?code=bad');
    await refused;
  });

  it('ignores addresses that are not its own', async () => {
    const exchange = vi.fn();
    const native = createNativeSignIn(exchange);
    let settled = false;
    native.expect().then(() => (settled = true), () => (settled = true));
    await native.handle('https://opentree.cjprerit.workers.dev/?code=abc');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(settled).toBe(false);
    expect(exchange).not.toHaveBeenCalled();
  });

  it('takes a closed tab with no address after it as a cancel', async () => {
    const native = createNativeSignIn(vi.fn(), 1000);
    const cancelled = expect(native.expect()).rejects.toMatchObject({ code: 'cancelled' });
    native.closed();
    await vi.advanceTimersByTimeAsync(1000);
    await cancelled;
  });

  it('does not cancel when the address arrives just after the tab closes', async () => {
    const exchange = vi.fn().mockResolvedValue(undefined);
    const native = createNativeSignIn(exchange, 1000);
    const done = native.expect();
    native.closed();
    await vi.advanceTimersByTimeAsync(300);
    await native.handle('app.opentree.family://auth-callback?code=abc');
    await vi.advanceTimersByTimeAsync(5000);
    await expect(done).resolves.toBeUndefined();
  });
});
