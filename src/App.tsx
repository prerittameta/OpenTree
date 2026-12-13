import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sampleData } from './data/sample';
import type { Lang, Person, TreeData } from './types';
import { buildGraph, fullName } from './lib/graph';
import { kinshipBetween, kinshipFrom } from './lib/kinship';
import { computeLayout } from './lib/layout';
import { DEVICE_DARK, loadThemeSetting, resolveTheme, saveThemeSetting, type ThemeSetting } from './lib/theme';
import { addRelative, blankTree, isTreeData, loadData, removePerson, saveData, updatePerson, type NewRelative, type RelativeKind } from './lib/store';
import { CompareBar, type Compare } from './components/CompareBar';
import { Icon } from './components/Icon';
import { ProfilePanel } from './components/ProfilePanel';
import { TopBar } from './components/TopBar';
import { TreeCanvas, type CanvasHandle } from './components/TreeCanvas';

const LANG_KEY = 'open-tree:lang';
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

export default function App() {
  const [data, setData] = useState<TreeData>(loadData);
  const [viewerChoice, setViewerChoice] = useState(data.meId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [compare, setCompare] = useState<Compare>({ step: 'off' });
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'hi'));
  const [notice, setNotice] = useState('');
  const [hint, setHint] = useState(() => !localStorage.getItem(HINT_KEY));
  const [refit, setRefit] = useState(0);
  const canvas = useRef<CanvasHandle>(null);
  const narrow = useMedia('(max-width: 760px)');
  const [theme, setTheme] = useTheme();

  const graph = useMemo(() => buildGraph(data), [data]);
  const layout = useMemo(() => computeLayout(data, graph), [data, graph]);
  const viewerId = graph.byId.has(viewerChoice) ? viewerChoice : data.meId;
  const viewer = graph.byId.get(viewerId)!;
  const kin = useMemo(() => kinshipFrom(graph, viewerId), [graph, viewerId]);
  const selected = selectedId ? graph.byId.get(selectedId) : undefined;

  const forward = useMemo(() => (compare.step === 'shown' ? kinshipBetween(graph, compare.a, compare.b) : null), [graph, compare]);
  const backward = useMemo(() => (compare.step === 'shown' ? kinshipBetween(graph, compare.b, compare.a) : null), [graph, compare]);

  useEffect(() => {
    if (!saveData(data)) setNotice('This browser has run out of room to save. Remove a few photos, or save a copy from the menu.');
  }, [data]);

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 7000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Open on the whole family, then settle on the person using the app.
  useEffect(() => {
    canvas.current?.fit(false);
    const timer = setTimeout(() => canvas.current?.focus(data.meId), 700);
    return () => clearTimeout(timer);
    // Runs on first load and whenever the whole tree is replaced.
  }, [refit]);

  useEffect(() => {
    if (selectedId) canvas.current?.focus(selectedId);
  }, [selectedId, narrow]);

  useEffect(() => {
    if (forward) canvas.current?.frame(forward.people);
  }, [forward]);

  const dismissHint = useCallback(() => {
    setHint(false);
    localStorage.setItem(HINT_KEY, '1');
  }, []);

  const open = (id: string) => {
    setSelectedId(id);
    setEditId(null);
    setCompare({ step: 'off' });
  };

  const pick = (id: string) => {
    dismissHint();
    if (compare.step === 'first') setCompare({ step: 'second', a: id });
    else if (compare.step === 'second') {
      if (id !== compare.a) setCompare({ step: 'shown', a: compare.a, b: id });
    } else open(id);
  };

  const replaceTree = (next: TreeData, editOwner = false) => {
    setData(next);
    setViewerChoice(next.meId);
    setSelectedId(editOwner ? next.meId : null);
    setEditId(editOwner ? next.meId : null);
    setCompare({ step: 'off' });
    setRefit((n) => n + 1);
  };

  const exportTree = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `open-tree-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importTree = async (file: File) => {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isTreeData(parsed)) throw new Error('shape');
      if (window.confirm('Open this copy? It replaces the tree now on screen.')) replaceTree(parsed);
    } catch {
      setNotice('That file is not a saved Open Tree copy. Choose a file made with “Save a copy to this device”.');
    }
  };

  const add = (kind: RelativeKind, draft: NewRelative) => {
    if (!selectedId) return;
    const out = addRelative(data, kind, selectedId, draft);
    if (!out) return;
    setData(out.data);
    setSelectedId(out.id);
    setEditId(out.id);
  };

  const save = (person: Person) => {
    setData((d) => updatePerson(d, person));
    setEditId(null);
  };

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
        onPick={pick}
        onBackground={() => setSelectedId(null)}
      />

      <TopBar
        data={data}
        graph={graph}
        viewerId={viewerId}
        lang={lang}
        theme={theme}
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
        onLang={setLang}
        onTheme={setTheme}
        onExport={exportTree}
        onImport={importTree}
        onReset={() => {
          if (window.confirm('Bring back the sample family? The tree now on screen will be replaced. Save a copy first if you want to keep it.')) replaceTree(sampleData());
        }}
        onNew={() => {
          if (window.confirm('Start your own tree? The tree now on screen will be replaced. Save a copy first if you want to keep it.')) replaceTree(blankTree(), true);
        }}
      />

      {viewerId !== data.meId && (
        <p className="ribbon" role="status">
          <Icon name="eye" size={16} />
          <span>
            Seeing the tree as {fullName(viewer)}. A lock marks what others have not shared with {viewer.given}.
          </span>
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
          onRemove={() => {
            setData((d) => removePerson(d, selected.id));
            setSelectedId(null);
          }}
          onShowPath={() => {
            setCompare({ step: 'shown', a: viewerId, b: selected.id });
            setSelectedId(null);
          }}
          onViewAs={() => {
            setViewerChoice(selected.id);
            setCompare({ step: 'off' });
          }}
        />
      )}

      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}
    </div>
  );
}
