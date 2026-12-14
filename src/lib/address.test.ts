import { afterEach, describe, expect, it, vi } from 'vitest';
import { testTree } from '../db/harness';
import { addressPath, comesBackTo, parseLocation, parseNext, parsePath, redirectFor, treeToShow, type Address } from './address';
import { buildGraph } from './graph';
import { visibleFamilyIds } from './groves';
import { returnAddress } from './redirect';

const ID = '6f1c2a9e-0b7d-4c52-9a4e-3d8f5b1a7c20';
const OTHER = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';

describe('reading an address', () => {
  it('knows each page of the app', () => {
    expect(parsePath('/')).toEqual({ page: 'start' });
    expect(parsePath('')).toEqual({ page: 'start' });
    expect(parsePath('/sign-in')).toEqual({ page: 'sign-in', next: null });
    expect(parsePath('/home')).toEqual({ page: 'home' });
    expect(parsePath(`/tree/${ID}`)).toEqual({ page: 'tree', id: ID });
  });

  it('does not mind a slash at the end', () => {
    expect(parsePath('/home/')).toEqual({ page: 'home' });
    expect(parsePath('/sign-in/')).toEqual({ page: 'sign-in', next: null });
    expect(parsePath(`/tree/${ID}/`)).toEqual({ page: 'tree', id: ID });
  });

  it('leaves the plain pages to the host, with or without the slash', () => {
    for (const path of ['/about', '/about/', '/privacy', '/privacy/', '/terms', '/terms/']) {
      expect(parsePath(path)).toEqual({ page: 'static', path: `${path.replace(/\/$/, '')}/` });
    }
  });

  it('calls anything else missing, and a tree with no usable id a tree that is not available', () => {
    for (const path of ['/nope', '/home/x', '/tree', `/tree/${ID}/people`, '/Home']) expect(parsePath(path)).toEqual({ page: 'missing' });
    for (const segment of ['%E0%A4%A', '..%2F..%2Fhome', 'Sharma%20Family', 'x'.repeat(65)]) {
      expect(parsePath(`/tree/${segment}`)).toEqual({ page: 'tree', id: null });
    }
  });

  it('reads a path that starts with two slashes as a path, never as a host', () => {
    for (const location of ['//evil.example/home', '//x/sign-in', `//x/tree/${ID}`, '/\\evil.example/home']) expect(parseLocation(location), location).toEqual({ page: 'missing' });
  });

  it('writes an address back as the same path', () => {
    const pages: Address[] = [{ page: 'start' }, { page: 'sign-in', next: null }, { page: 'home' }, { page: 'tree', id: ID }, { page: 'static', path: '/about/' }];
    for (const page of pages) expect(parseLocation(addressPath(page))).toEqual(page);
    expect(parseLocation(addressPath({ page: 'sign-in', next: { page: 'tree', id: ID } }))).toEqual({ page: 'sign-in', next: { page: 'tree', id: ID } });
  });
});

describe('where a sign-in is to go afterwards', () => {
  it('takes the app’s own signed-in pages', () => {
    expect(parseNext('/home')).toEqual({ page: 'home' });
    expect(parseNext(`/tree/${ID}`)).toEqual({ page: 'tree', id: ID });
    expect(parseNext(`/tree/${ID}?utm=x#top`)).toEqual({ page: 'tree', id: ID });
  });

  it('turns away everything that could lead elsewhere', () => {
    for (const raw of [
      'https://evil.example/home',
      '//evil.example/home',
      '///evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '/%5Cevil.example',
      'javascript:alert(1)',
      'data:text/html,x',
      'home',
      '',
      '/\n/evil.example',
      '/sign-in',
      '/',
      '/about/',
      '/nope',
      `/tree/${ID}/../../x`,
      '/tree/%2F%2Fevil.example',
      '/tree/..%2F..%2Fhome',
      null,
      undefined,
    ]) {
      expect(parseNext(raw), String(raw)).toBeNull();
    }
  });

  it('is read from ?next= of the sign-in address, and a bad one means home', () => {
    expect(parseLocation(`/sign-in?next=${encodeURIComponent(`/tree/${ID}`)}`)).toEqual({ page: 'sign-in', next: { page: 'tree', id: ID } });
    const bad = parseLocation(`/sign-in?next=${encodeURIComponent('https://evil.example/')}`);
    expect(bad).toEqual({ page: 'sign-in', next: null });
    expect(comesBackTo(bad)).toEqual({ page: 'home' });
  });

  it('is rebuilt from its parts, so nothing but the id of the page can come out', () => {
    const next = parseNext(`/tree/${ID}?x=//evil.example`)!;
    expect(addressPath({ page: 'sign-in', next })).toBe(`/sign-in?next=%2Ftree%2F${ID}`);
  });
});

describe('returnAddress, the one place a sign-in decides where it comes back', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is this site’s own address plus the wanted page', () => {
    vi.stubGlobal('window', { location: { origin: 'https://opentree.cjprerit.workers.dev', pathname: '/sign-in', search: '?next=https://evil.example' } });
    expect(returnAddress()).toBe('https://opentree.cjprerit.workers.dev/home');
    expect(returnAddress({ page: 'tree', id: ID })).toBe(`https://opentree.cjprerit.workers.dev/tree/${ID}`);
    const hostile = parseLocation('/sign-in?next=%2F%2Fevil.example');
    expect(returnAddress(comesBackTo(hostile))).toBe('https://opentree.cjprerit.workers.dev/home');
  });
});

describe('who may be where', () => {
  it('sends a signed-in visitor at / on to /home, and shows / to a signed-out one', () => {
    expect(redirectFor({ page: 'start' }, true)).toEqual({ page: 'home' });
    expect(redirectFor({ page: 'start' }, false)).toBeNull();
  });

  it('sends a signed-out visitor at /home to /sign-in, to come back to /home', () => {
    const to = redirectFor({ page: 'home' }, false)!;
    expect(addressPath(to)).toBe('/sign-in');
    expect(comesBackTo(to)).toEqual({ page: 'home' });
    expect(redirectFor({ page: 'home' }, true)).toBeNull();
  });

  it('sends a signed-out visitor at a tree to /sign-in, to come back to that tree, and says nothing about the id', () => {
    const to = redirectFor({ page: 'tree', id: ID }, false)!;
    expect(comesBackTo(to)).toEqual({ page: 'tree', id: ID });
    expect(addressPath(redirectFor({ page: 'tree', id: null }, false)!)).toBe('/sign-in');
    expect(redirectFor({ page: 'tree', id: ID }, true)).toBeNull();
  });

  it('sends a signed-in visitor at /sign-in to the page they wanted, or home', () => {
    expect(redirectFor({ page: 'sign-in', next: { page: 'tree', id: ID } }, true)).toEqual({ page: 'tree', id: ID });
    expect(redirectFor({ page: 'sign-in', next: null }, true)).toEqual({ page: 'home' });
    expect(redirectFor({ page: 'sign-in', next: null }, false)).toBeNull();
  });

  it('leaves the plain pages and missing pages alone', () => {
    for (const signedIn of [true, false]) {
      expect(redirectFor({ page: 'static', path: '/about/' }, signedIn)).toBeNull();
      expect(redirectFor({ page: 'missing' }, signedIn)).toBeNull();
    }
  });

  it('never sends anyone in a circle: from any address, following redirects ends within two steps', () => {
    const starts = ['/', '/sign-in', '/home', `/tree/${ID}`, '/tree/%', '/about', '/zzz', `/sign-in?next=${encodeURIComponent(`/tree/${ID}`)}`, '/sign-in?next=%2Fsign-in', '/sign-in?next=%2F'];
    for (const signedIn of [true, false]) {
      for (const start of starts) {
        let address = parseLocation(start);
        let steps = 0;
        for (let to = redirectFor(address, signedIn); to; to = redirectFor(address, signedIn)) {
          address = to;
          steps += 1;
          expect(steps, `${start} signedIn=${signedIn}`).toBeLessThanOrEqual(2);
        }
      }
    }
  });
});

describe('opening a tree by its id', () => {
  const data = testTree();
  data.meId = 'arjun';
  const visible = visibleFamilyIds(data, buildGraph(data));

  it('knows which trees Arjun may open: his two and the one linked through Mishra', () => {
    expect([...visible].sort()).toEqual(['gupta', 'mishra', 'sharma']);
  });

  it('opens the tree of a family he can see, also on a reload of its address', () => {
    expect(treeToShow({ page: 'tree', id: 'sharma' }, visible)).toBe('sharma');
    // A reload starts from the address alone.
    expect(treeToShow(parseLocation('/tree/gupta'), visible)).toBe('gupta');
  });

  it('shows nothing for an id he cannot see, and the same nothing for an id nobody has', () => {
    expect(treeToShow(parseLocation('/tree/verma'), visible)).toBeNull();
    expect(treeToShow(parseLocation('/tree/kapoor'), visible)).toBeNull();
    expect(treeToShow(parseLocation(`/tree/${OTHER}`), visible)).toBeNull();
    expect(treeToShow(parseLocation('/tree/%'), visible)).toBeNull();
    expect(treeToShow({ page: 'home' }, visible)).toBeNull();
  });

  it('sees no tree at all when the viewer is not in the data', () => {
    data.meId = 'nobody-here';
    expect(visibleFamilyIds(data, buildGraph(data)).size).toBe(0);
  });
});
