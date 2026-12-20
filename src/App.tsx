import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Person, TreeData } from './types';
import { Refusal, type Account, type Backend } from './lib/backend';
import { buildGraph, fullName } from './lib/graph';
import { kinshipBetween, kinshipFrom } from './lib/kinship';
import { computeLayout, foldIsOpen, foldView, loadOpenFolds, loadShutFolds, marriedOutFolds, saveOpenFolds, saveShutFolds, type MarriedOut } from './lib/layout';
import { loadFramesShown, saveFramesShown } from './lib/frames';
import { canEdit, canSee } from './lib/privacy';
import { blockFamily, explainAction, loadRequests, loadSentRequests, nameBlock, namesIn, removeBlock, type SentRequest } from './lib/family';
import { treeOfFamily, visibleFamilyIds } from './lib/groves';
import { GroveHome } from './components/GroveHome';
import { CANNOT_ADD, addRelative, askToAddRelative, explain, loadTree, savePerson } from './lib/remote';
import { START, HOME, addressPath, comesBackTo, parseLocation, redirectFor, treeToShow, type Address } from './lib/address';
import { returnAddress } from './lib/redirect';
import { go, useLocation } from './lib/router';
import { createSignIn } from './lib/signin';
import { t, useLanguage } from './lib/i18n';
import { DEVICE_DARK, loadThemeSetting, resolveTheme, saveThemeSetting, type ThemeSetting } from './lib/theme';
import { forgetKeptTree, keptTree, type NewRelative, type RelativeKind } from './lib/store';
import { CompareBar, type Compare } from './components/CompareBar';
import { LoadFailed, NotAvailable, RemovedSelf, SignInScreen, StartScreen, Waiting } from './components/Gate';
import { Landing } from './components/Landing';
import { Icon } from './components/Icon';
import { Manage, type ManageTab } from './components/Manage';
import { ProfilePanel } from './components/ProfilePanel';
import { TopBar } from './components/TopBar';
import { TreeCanvas, type CanvasHandle } from './components/TreeCanvas';

const HINT_KEY = 'open-tree:hint-seen';

/** Whether a media query holds, kept up to date as the window or the device setting changes. */
function useMedia(query: string) {
  const [holds, setHolds] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setHolds(media.matches);
    onChange();
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [query]);
  return holds;
}

/** The theme chosen in the menu. The choice is kept on this device. */
function useTheme() {
  const [setting, setSetting] = useState<ThemeSetting>(() => loadThemeSetting());
  const theme = resolveTheme(setting, useMedia(DEVICE_DARK));

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    // The browser's own bars take the colour of the canvas.
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--canvas').trim());
  }, [theme]);

  const choose = useCallback((next: ThemeSetting) => {
    setSetting(next);
    saveThemeSetting(next);
  }, []);
  return [setting, choose] as const;
}

/** Remembers that a link was sent, for this tab only. A browser that blocks storage simply forgets on a reload. */
function tabMemory(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Where each address leads: signed out, the page before signing in or the sign-in; signed in, the home and the trees. */
export default function App({ backend }: { backend: Backend }) {
  const { lang } = useLanguage();
  const [theme, setTheme] = useTheme();
  const location = useLocation();
  const address = useMemo(() => parseLocation(location), [location]);
  // A sign-in started here comes back to the page this address says was wanted.
  const comeBack = useRef(HOME);
  useEffect(() => {
    comeBack.current = comesBackTo(address);
  });
  const signIn = useMemo(
    () => createSignIn(backend, { returnTo: () => returnAddress(comeBack.current), memory: tabMemory() }),
    [backend],
  );
  useEffect(() => signIn.start(), [signIn]);
  // Back from Google by the browser's back button: the page comes from memory, still on its way there.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => e.persisted && signIn.cameBack();
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [signIn]);
  const state = useSyncExternalStore(signIn.subscribe, signIn.get);

  // Until the first answer is in, nobody is sent anywhere: a session being found is not a signed-out visitor.
  const redirect = state.step === 'starting' ? null : redirectFor(address, state.step === 'in');
  const redirectTo = redirect ? addressPath(redirect) : null;
  useEffect(() => {
    if (redirectTo) go(redirectTo, { replace: true });
  }, [redirectTo]);

  const signOut = async () => {
    await signIn.signOut();
    go(addressPath(START), { replace: true });
  };

  // The plain pages are files the host serves, with a slash at the end. Reached without it, the browser is sent to the file.
  const toFile = address.page === 'static' && window.location.pathname !== address.path ? address.path : null;
  useEffect(() => {
    if (toFile) window.location.replace(toFile);
  }, [toFile]);

  if (state.step === 'starting' || redirect || toFile) return <Waiting>{t(lang, 'opening')}</Waiting>;
  if (state.step === 'in') {
    if (address.page === 'home' || address.page === 'tree') {
      return <Home key={state.account.id} backend={backend} account={state.account} theme={theme} onTheme={setTheme} onSignOut={() => void signOut()} address={address} />;
    }
    return <NotAvailable what="page" home={addressPath(HOME)} homeLabel={t(lang, 'goHome')} />;
  }
  if (address.page === 'start') {
    return (
      <Landing
        state={state}
        signIn={signIn}
        onPracticeLink={backend.openPracticeLink}
        theme={theme}
        onTheme={setTheme}
      />
    );
  }
  if (address.page === 'sign-in') {
    return <SignInScreen state={state} onSend={signIn.send} onGoogle={signIn.google} onStartOver={signIn.startOver} onPracticeLink={backend.openPracticeLink} />;
  }
  return <NotAvailable what="page" home={addressPath(START)} homeLabel={t(lang, 'goStart')} />;
}

interface HomeProps {
  backend: Backend;
  address: Address;
  account: Account;
  theme: ThemeSetting;
  onTheme(theme: ThemeSetting): void;
  onSignOut(): void;
}

type Loaded = { step: 'loading' } | { step: 'nobody' } | { step: 'failed'; offline: boolean } | { step: 'ready'; data: TreeData };

/** Fetches what the server holds for the signed-in account, and shows the tree once it is here. */
function Home(props: HomeProps) {
  const { lang } = useLanguage();
  const { backend, account } = props;
  const [loaded, setLoaded] = useState<Loaded>({ step: 'loading' });

  /** Reads the tree again. When that fails, a tree already on screen stays, and the caller hears of it. */
  const load = useCallback(async () => {
    try {
      const data = await loadTree(backend);
      setLoaded(data ? { step: 'ready', data } : { step: 'nobody' });
      return data;
    } catch (error) {
      setLoaded((was) => (was.step === 'ready' ? was : { step: 'failed', offline: error instanceof Refusal && error.code === 'network' }));
      throw error;
    }
  }, [backend]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  const retry = () => {
    setLoaded({ step: 'loading' });
    load().catch(() => undefined);
  };

  // An account in no tree has none to open, so a tree's address leads it to the home, where it can start one.
  const toHome = loaded.step === 'nobody' && props.address.page === 'tree';
  useEffect(() => {
    if (toHome) go(addressPath(HOME), { replace: true });
  }, [toHome]);

  if (loaded.step === 'loading') return <Waiting>{t(lang, 'opening')}</Waiting>;
  if (loaded.step === 'failed') return <LoadFailed account={account} offline={loaded.offline} onRetry={retry} onSignOut={props.onSignOut} />;
  if (loaded.step === 'nobody') return <StartScreen store={backend} account={account} onStarted={retry} onRetry={retry} onSignOut={props.onSignOut} />;
  // An account whose own person was removed is sent nothing of the tree, itself included.
  if (!loaded.data.people.some((p) => p.id === loaded.data.meId)) {
    return <RemovedSelf store={backend} account={account} personId={loaded.data.meId} onBack={retry} onSignOut={props.onSignOut} />;
  }
  return <SignedIn {...props} data={loaded.data} onReload={load} />;
}

/**
 * Home, and one open tree, kept mounted so coming back does not forget either. Which is
 * shown comes from the address. An address for a tree that is not one of the viewer's, or
 * that does not exist, shows the same plain page, so the address tells nothing.
 */
function SignedIn(props: TreeProps) {
  const { lang } = useLanguage();
  const { data, address } = props;
  const visible = useMemo(() => visibleFamilyIds(data, buildGraph(data)), [data]);
  const shown = treeToShow(address, visible);
  const [kept, setKept] = useState<string | null>(null);
  if (shown && shown !== kept) setKept(shown);
  const slice = useMemo(() => (kept && visible.has(kept) ? treeOfFamily(data, kept) : null), [data, kept, visible]);
  return (
    <div className="view-stack">
      <div className="view-home" hidden={address.page !== 'home'}>
        <GroveHome {...props} />
      </div>
      {slice && (
        <div className="view-tree" hidden={!shown}>
          <Tree key={kept} {...props} data={slice.tree} lens={slice.lens} onBack={() => go(addressPath(HOME))} />
        </div>
      )}
      {address.page === 'tree' && !shown && <NotAvailable what="tree" home={addressPath(HOME)} homeLabel={t(lang, 'goHome')} />}
    </div>
  );
}

interface TreeProps extends HomeProps {
  data: TreeData;
  /** Reads the tree from the server again, after a change. */
  onReload(): Promise<TreeData | null>;
  /** The signed-in person when this grove does not contain them. Not drawn. */
  lens?: Person | null;
  onBack?(): void;
}

function Tree({ backend, account, data, onReload, theme, onTheme: setTheme, onSignOut, lens = null, onBack }: TreeProps) {
  const [viewerChoice, setViewerChoice] = useState(data.meId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [compare, setCompare] = useState<Compare>({ step: 'off' });
  const { lang } = useLanguage();
  const [notice, setNotice] = useState('');
  const [hint, setHint] = useState(() => !localStorage.getItem(HINT_KEY));
  const [manage, setManage] = useState<ManageTab | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [sent, setSent] = useState<SentRequest[]>([]);
  const canvas = useRef<CanvasHandle>(null);
  const narrow = useMedia('(max-width: 760px)');

  const graph = useMemo(() => buildGraph(lens ? { ...data, people: [...data.people, lens] } : data), [data, lens]);
  const viewerId = graph.byId.has(viewerChoice) ? viewerChoice : data.meId;
  const drawn = useMemo(() => buildGraph(data), [data]);
  const folds = useMemo(() => marriedOutFolds(data, drawn), [data, drawn]);
  const [openFolds, setOpenFolds] = useState(() => loadOpenFolds(data.meId));
  const [shutFolds, setShutFolds] = useState(() => loadShutFolds(data.meId));
  const [showFrames, setShowFrames] = useState(() => loadFramesShown());
  const chooseFrames = useCallback((shown: boolean) => {
    setShowFrames(shown);
    saveFramesShown(shown);
  }, []);
  const openIds = useMemo(() => new Set(folds.filter((fold) => foldIsOpen(fold, openFolds, shutFolds)).map((fold) => fold.id)), [folds, openFolds, shutFolds]);
  const layout = useMemo(() => {
    const { omit, pills, frames } = foldView(showFrames, folds, openFolds, shutFolds);
    return computeLayout(data, drawn, { omit, pills, frames });
  }, [data, drawn, folds, openFolds, shutFolds, showFrames]);
  const viewer = graph.byId.get(viewerId)!;
  const kin = useMemo(() => kinshipFrom(graph, viewerId), [graph, viewerId]);
  const selected = selectedId ? graph.byId.get(selectedId) : undefined;

  const forward = useMemo(() => (compare.step === 'shown' ? kinshipBetween(graph, compare.a, compare.b) : null), [graph, compare]);
  const backward = useMemo(() => (compare.step === 'shown' ? kinshipBetween(graph, compare.b, compare.a) : null), [graph, compare]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Open on the whole family, then settle on the person using the app.
  useEffect(() => {
    canvas.current?.fit(false);
    const homeId = data.people.some((p) => p.id === data.meId) ? data.meId : data.people[0]?.id;
    const timer = setTimeout(() => homeId && canvas.current?.focus(homeId), 700);
    return () => clearTimeout(timer);
    // Runs once, when the tree first arrives.
  }, []);

  useEffect(() => {
    if (selectedId && layout.cards.has(selectedId)) canvas.current?.focus(selectedId);
  }, [selectedId, narrow, layout]);

  const shownAs = useRef(viewerId);
  useEffect(() => {
    if (shownAs.current === viewerId) return;
    shownAs.current = viewerId;
    setOpenFolds(loadOpenFolds(viewerId));
    setShutFolds(loadShutFolds(viewerId));
    canvas.current?.focus(viewerId);
  }, [viewerId]);

  const reveal = useCallback(
    (ids: readonly string[]) => {
      const hit = folds.filter((fold) => !foldIsOpen(fold, openFolds, shutFolds) && fold.members.some((id) => ids.includes(id)));
      if (!hit.length) return;
      setOpenFolds((prev) => {
        const next = new Set(prev);
        for (const fold of hit) if (!fold.defaultOpen) next.add(fold.id);
        saveOpenFolds(viewerId, next);
        return next;
      });
      setShutFolds((prev) => {
        const next = new Set(prev);
        for (const fold of hit) if (fold.defaultOpen) next.delete(fold.id);
        saveShutFolds(viewerId, next);
        return next;
      });
    },
    [folds, viewerId, openFolds, shutFolds],
  );

  useEffect(() => {
    if (forward) {
      reveal(forward.people);
      canvas.current?.frame(forward.people);
    }
  }, [forward, reveal, layout]);

  // The menu says how many questions are waiting, from the first moment.
  useEffect(() => {
    let current = true;
    loadRequests(backend)
      .then((requests) => current && setWaiting(requests.filter((r) => r.state === 'open').length))
      .catch(() => undefined);
    loadSentRequests(backend)
      .then((rows) => current && setSent(rows))
      .catch(() => undefined);
    return () => {
      current = false;
    };
    // The tree is read again after anything is added or answered, so the notes of waiting profiles follow it.
  }, [backend, data]);

  /** Something that changes the tree was done in a screen of its own: read the tree again. */
  const refresh = useCallback(async () => {
    try {
      await onReload();
    } catch {
      setNotice('That went through, but the tree could not be read again. Check your connection and reload the page.');
    }
  }, [onReload]);

  /** A person was removed from the open profile. */
  const removed = async (name: string) => {
    setSelectedId(null);
    await refresh();
    setNotice(`${name} was removed. You can bring them back from the menu, under “People you removed”.`);
  };

  const dismissHint = useCallback(() => {
    setHint(false);
    localStorage.setItem(HINT_KEY, '1');
  }, []);

  const open = (id: string) => {
    reveal([id]);
    setSelectedId(id);
    setEditId(null);
    setCompare({ step: 'off' });
    canvas.current?.focus(id);
  };

  const toggleFold = (id: string) => {
    const fold = folds.find((item) => item.id === id);
    if (fold?.defaultOpen) {
      setShutFolds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        saveShutFolds(viewerId, next);
        return next;
      });
      return;
    }
    setOpenFolds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveOpenFolds(viewerId, next);
      return next;
    });
  };

  /** The viewer looks after the family the block belongs to, or one the couple is in. */
  const mayRenameBlock = (fold: MarriedOut) => {
    if (viewerId !== data.meId) return false;
    if (fold.familyId) return !!data.families.find((f) => f.id === fold.familyId)?.admins.includes(data.meId);
    const anchor = drawn.byId.get(fold.anchorId);
    const partner = fold.partnerId ? drawn.byId.get(fold.partnerId) : undefined;
    return !!anchor && !!blockFamily(data, data.meId, anchor, ...(partner ? [partner] : []));
  };

  /** Names the block for the whole family, or with null takes its stored title away. Resolves to what went wrong, in words. */
  const renameBlock = async (fold: MarriedOut, title: string | null): Promise<string> => {
    try {
      if (title === null) {
        if (fold.rowId) await removeBlock(backend, fold.rowId);
      } else {
        const anchor = drawn.byId.get(fold.anchorId);
        const partner = fold.partnerId ? drawn.byId.get(fold.partnerId) : undefined;
        const familyId = fold.familyId ?? (anchor ? blockFamily(data, data.meId, anchor, ...(partner ? [partner] : [])) : undefined);
        if (!familyId) return explainAction(new Refusal('42501', ''), 'block', lang);
        await nameBlock(backend, familyId, fold.anchorId, fold.partnerId ?? null, title);
      }
    } catch (error) {
      return explainAction(error, 'block', lang);
    }
    await refresh();
    return '';
  };

  const pick = (id: string) => {
    dismissHint();
    if (compare.step === 'first') setCompare({ step: 'second', a: id });
    else if (compare.step === 'second') {
      if (id !== compare.a) setCompare({ step: 'shown', a: compare.a, b: id });
    } else open(id);
  };

  const download = (text: string, name: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Downloads the part of the tree this account can see, as a file. */
  const exportTree = () => download(JSON.stringify(data, null, 2), `open-tree-${new Date().toISOString().slice(0, 10)}.json`);

  // The prototype kept a whole tree in this browser. It is not read any more, and it is the person's to keep or remove.
  const [kept, setKept] = useState(() => keptTree());

  /** Adds a relative of the open profile on the server, then shows them. Resolves to what went wrong, if anything. */
  const add = async (kind: RelativeKind, draft: NewRelative): Promise<string | null> => {
    if (!selectedId) return null;
    let id: string;
    try {
      id = await addRelative(backend, kind, selectedId, draft);
    } catch (error) {
      if (!(error instanceof Refusal) || error.code !== '42501') return explain(error, CANNOT_ADD);
      try {
        id = await askToAddRelative(backend, kind, selectedId, draft);
        setNotice('A request was sent. Nothing changes for them until they agree.');
      } catch (again) {
        return explain(again, CANNOT_ADD);
      }
    }
    try {
      const next = await onReload();
      const added = next?.people.find((p) => p.id === id);
      if (next && added) {
        setSelectedId(id);
        // Whoever adds a relative may go on editing them only if the rules let them.
        setEditId(canEdit(next, buildGraph(next), next.meId, added) ? id : null);
      }
      return null;
    } catch {
      return 'The relative was added, but the tree could not be read again. Check your connection and reload the page.';
    }
  };

  /** Saves an edited profile on the server. Resolves to one line for each part the server refused. */
  const save = async (person: Person): Promise<string[]> => {
    const before = graph.byId.get(person.id);
    if (!before) return [];
    const refused = await savePerson(backend, before, person);
    await onReload();
    if (!refused.length) setEditId(null);
    return refused;
  };

  const who = namesIn(data, graph);
  const waitingNames = new Map<string, string>();
  for (const request of sent) {
    if (request.state !== 'open' || !request.profileId || !request.askedPerson) continue;
    const name = who.name(request.askedPerson);
    if (!name) continue;
    const prev = waitingNames.get(request.profileId);
    waitingNames.set(request.profileId, prev ? `${prev} and ${name}` : name);
  }

  const insets = {
    top: narrow ? 118 : 76,
    left: narrow ? 0 : 70,
    right: !narrow && selected ? 424 : 0,
    bottom: narrow && selected ? Math.round(window.innerHeight * 0.58) : compare.step === 'shown' ? 220 : compare.step !== 'off' ? 90 : 0,
  };

  return (
    <div className={`app${selected ? ' has-panel' : ''}${compare.step !== 'off' ? ' has-compare' : ''}`}>
      <TreeCanvas
        ref={canvas}
        data={data}
        graph={graph}
        layout={layout}
        viewerId={viewerId}
        kin={kin}
        lang={lang}
        selectedId={selectedId}
        path={forward}
        pickedId={compare.step === 'second' ? compare.a : null}
        insets={insets}
        waiting={waitingNames}
        onPick={pick}
        onBackground={() => setSelectedId(null)}
        folds={folds}
        openFolds={openIds}
        showFrames={showFrames}
        onToggleFold={toggleFold}
        canRename={mayRenameBlock}
        onRename={renameBlock}
      />

      <TopBar
        data={data}
        graph={graph}
        viewerId={viewerId}
        theme={theme}
        showFrames={showFrames}
        comparing={compare.step !== 'off'}
        onSelect={open}
        onViewAs={(id) => {
          setViewerChoice(id);
          setCompare({ step: 'off' });
        }}
        onCompare={() => {
          setSelectedId(null);
          setCompare(compare.step === 'off' ? { step: 'first' } : { step: 'off' });
        }}
        onTheme={setTheme}
        onFrames={chooseFrames}
        account={account}
        waiting={waiting}
        isAdmin={data.families.some((f) => f.admins.includes(data.meId))}
        onManage={setManage}
        onExport={exportTree}
        onSignOut={onSignOut}
        onBack={onBack}
        kept={
          kept === null
            ? undefined
            : {
                onSave: () => download(kept, 'open-tree-kept-in-this-browser.json'),
                onRemove: () => {
                  if (!window.confirm('Remove the tree this browser kept from before signing in? Save it first if you want to keep it. The tree you are signed in to is not touched.')) return;
                  forgetKeptTree();
                  setKept(null);
                },
              }
        }
      />

      {viewerId !== data.meId && (
        <p className="ribbon" role="status">
          <Icon name="eye" size={16} />
          <span>
            Seeing the tree as {fullName(viewer)}. A lock marks what others have not shared with {viewer.given}.
          </span>
          <button type="button" className="bar-button is-small" onClick={() => canvas.current?.focus(viewerId)}>
            Show {viewer.given}
          </button>
          <button type="button" className="bar-button is-small" onClick={() => setViewerChoice(data.meId)}>
            Back to me
          </button>
        </p>
      )}

      <div className="zoom" role="group" aria-label="Move around the tree">
        <button type="button" className="icon-button" onClick={() => canvas.current?.zoomBy(1.35)} aria-label="Zoom in">
          <Icon name="plus" />
        </button>
        <button type="button" className="icon-button" onClick={() => canvas.current?.zoomBy(1 / 1.35)} aria-label="Zoom out">
          <Icon name="minus" />
        </button>
        <button type="button" className="icon-button" onClick={() => canvas.current?.fit()} aria-label="Show the whole family">
          <Icon name="fit" />
        </button>
        <button type="button" className="icon-button" onClick={() => canvas.current?.focus(viewerId)} aria-label={viewerId === data.meId ? 'Centre on me' : `Centre on ${viewer.given}`}>
          <Icon name="me" />
        </button>
      </div>

      {hint && !selected && compare.step === 'off' && (
        <p className="hint-bar">
          Drag to move around. Pinch or scroll to zoom. Tap a person to open their profile.
          <button type="button" className="icon-button" onClick={dismissHint} aria-label="Hide this tip">
            <Icon name="close" size={16} />
          </button>
        </p>
      )}

      <CompareBar
        graph={graph}
        compare={compare}
        forward={forward}
        backward={backward}
        lang={lang}
        named={(id) => {
          const p = graph.byId.get(id);
          return !!p && canSee(data, graph, viewerId, p, 'identity');
        }}
        onSwap={() => compare.step === 'shown' && setCompare({ step: 'shown', a: compare.b, b: compare.a })}
        onClose={() => setCompare({ step: 'off' })}
        onSelect={open}
      />

      {selected && (
        <ProfilePanel
          key={selected.id}
          data={data}
          graph={graph}
          viewerId={viewerId}
          person={selected}
          kin={kin.get(selected.id)}
          lang={lang}
          startEditing={editId === selected.id}
          onClose={() => setSelectedId(null)}
          onSelect={open}
          onSave={save}
          onAdd={add}
          onShowPath={() => {
            setCompare({ step: 'shown', a: viewerId, b: selected.id });
            setSelectedId(null);
          }}
          onViewAs={() => {
            setViewerChoice(selected.id);
            setCompare({ step: 'off' });
          }}
          store={backend}
          onRemoved={(name) => void removed(name)}
          waitingNames={sent
            .filter((r) => r.state === 'open' && r.profileId === selected.id && r.askedPerson)
            .map((r) => namesIn(data, graph).name(r.askedPerson))
            .filter((name): name is string => !!name)}
          onChanged={refresh}
        />
      )}

      {manage && <Manage store={backend} data={data} tab={manage} onChanged={refresh} onWaiting={setWaiting} onClose={() => setManage(null)} />}

      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}
    </div>
  );
}
