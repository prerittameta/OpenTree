import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { sampleData } from '../data/sample';
import { LanguageProvider } from './i18n';
import { buildGraph } from './graph';
import { computeLayout, foldView, marriedOutFolds } from './layout';
import { DEFAULT_FRAMES, FRAMES_KEY, loadFramesShown, parseFramesShown, saveFramesShown } from './frames';
import { TopBar } from '../components/TopBar';
import { TreeCanvas } from '../components/TreeCanvas';

function memory(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

const blocked = {
  getItem(): string | null {
    throw new Error('storage is blocked');
  },
  setItem(): void {
    throw new Error('storage is blocked');
  },
};

describe('frames setting', () => {
  it('shows frames until someone turns them off', () => {
    expect(DEFAULT_FRAMES).toBe(true);
    expect(loadFramesShown(memory())).toBe(true);
    expect(parseFramesShown(null)).toBe(true);
  });

  it('remembers the choice across a reload', () => {
    const storage = memory();
    expect(saveFramesShown(false, storage)).toBe(true);
    expect(storage.kept.get(FRAMES_KEY)).toBe('off');
    expect(loadFramesShown(storage)).toBe(false);
    expect(saveFramesShown(true, storage)).toBe(true);
    expect(loadFramesShown(storage)).toBe(true);
  });

  it('treats anything it does not know as frames shown', () => {
    for (const junk of ['', 'ON', 'false', '0', 'hidden']) expect(loadFramesShown(memory({ [FRAMES_KEY]: junk }))).toBe(true);
    for (const junk of [null, undefined, 0, false, {}, ['off']]) expect(parseFramesShown(junk)).toBe(true);
  });

  it('falls back to shown when the browser blocks storage', () => {
    expect(loadFramesShown(blocked)).toBe(true);
    expect(saveFramesShown(false, blocked)).toBe(false);
  });
});

describe('hiding frames', () => {
  const data = sampleData();
  const graph = buildGraph(data);
  const folds = marriedOutFolds(data, graph);
  const open = new Set<string>();
  const shut = new Set<string>();

  it('drops the outlines and draws the folded branches, without touching who is open', () => {
    const shown = foldView(true, folds, open, shut);
    const hidden = foldView(false, folds, open, shut);
    expect(shown.frames.length).toBeGreaterThan(0);
    expect(shown.omit.size).toBeGreaterThan(0);
    expect(hidden.frames).toEqual([]);
    expect(hidden.pills.size).toBe(0);
    expect(hidden.omit.size).toBe(0);
    expect(open.size).toBe(0);
    expect(shut.size).toBe(0);
    const away = [...shown.omit][0];
    expect(computeLayout(data, graph, shown).cards.has(away)).toBe(false);
    expect(computeLayout(data, graph, hidden).cards.has(away)).toBe(true);
    expect(foldView(true, folds, open, shut).omit.has(away)).toBe(true);
  });
});

function bar(showFrames: boolean) {
  const data = sampleData();
  const graph = buildGraph(data);
  return renderToStaticMarkup(
    <LanguageProvider>
      <TopBar
        data={data}
        graph={graph}
        viewerId={data.meId}
        theme="light"
        showFrames={showFrames}
        comparing={false}
        account={{ id: 'me', email: 'me@example.com' }}
        waiting={0}
        isAdmin={false}
        onSelect={() => undefined}
        onViewAs={() => undefined}
        onCompare={() => undefined}
        onTheme={() => undefined}
        onFrames={() => undefined}
        onExport={() => undefined}
        onSignOut={() => undefined}
        onManage={() => undefined}
      />
    </LanguageProvider>,
  );
}

describe('the frames switch in the top bar', () => {
  it('sits beside the language switch and starts pressed', () => {
    const html = bar(loadFramesShown(memory()));
    expect(html).toContain('aria-pressed="true">Frames</button>');
    const lang = html.indexOf('>English<');
    const frames = html.indexOf('>Frames<');
    expect(lang).toBeGreaterThan(-1);
    expect(lang).toBeLessThan(frames);
  });

  it('is not pressed when frames are hidden', () => {
    const html = bar(false);
    expect(html).toContain('>Frames</button>');
    expect(html).toContain('aria-pressed="false"');
  });
});

describe('the canvas', () => {
  const data = sampleData();
  const graph = buildGraph(data);
  const folds = marriedOutFolds(data, graph);
  const open = new Set<string>();
  const shut = new Set<string>();

  function canvas(shown: boolean) {
    const drawing = foldView(shown, folds, open, shut);
    const layout = computeLayout(data, graph, drawing);
    return renderToStaticMarkup(
      <TreeCanvas
        data={data}
        graph={graph}
        layout={layout}
        viewerId={data.meId}
        kin={new Map()}
        lang="en"
        selectedId={null}
        path={null}
        pickedId={null}
        insets={{ top: 0, right: 0, bottom: 0, left: 0 }}
        folds={folds}
        openFolds={new Set(folds.filter((fold) => fold.defaultOpen).map((fold) => fold.id))}
        showFrames={shown}
        onPick={() => undefined}
        onBackground={() => undefined}
      />,
    );
  }

  it('draws the dotted frames, and leaves them out when the switch is off', () => {
    expect(canvas(true)).toContain('fold-frame');
    const hidden = canvas(false);
    expect(hidden).not.toContain('fold-frame');
    expect(hidden).not.toContain('fold-pill');
    expect(hidden).not.toContain('fold-title');
  });
});
