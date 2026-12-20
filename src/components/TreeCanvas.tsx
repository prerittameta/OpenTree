import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { Lang, TreeData } from '../types';
import { fullName, isDeceased, yearOf, type Graph } from '../lib/graph';
import { shortLabel, type Kinship } from '../lib/kinship';
import { AVATAR, AVATAR_CY, CARD_H, CARD_W, foldName, type CardPos, type Layout, type MarriedOut } from '../lib/layout';
import { canSee } from '../lib/privacy';
import { fill, t } from '../lib/i18n';
import { familyTextColor, ringColors } from '../lib/theme';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface CanvasHandle {
  /** Show the whole tree. */
  fit(animate?: boolean): void;
  /** Centre on one person. */
  focus(id: string, animate?: boolean): void;
  /** Show a group of people, such as the path between two relatives. */
  frame(ids: string[]): void;
  zoomBy(factor: number): void;
}

interface Props {
  data: TreeData;
  graph: Graph;
  layout: Layout;
  viewerId: string;
  kin: Map<string, Kinship>;
  lang: Lang;
  selectedId: string | null;
  /** The relation being shown, drawn as a lit path. */
  path: Kinship | null;
  /** The first person chosen while picking two people to compare. */
  pickedId: string | null;
  insets: Insets;
  onPick(id: string): void;
  onBackground(): void;
  /** Married-out branches. Open ones are listed; the rest are folded. */
  folds?: readonly MarriedOut[];
  openFolds?: ReadonlySet<string>;
  onToggleFold?(id: string): void;
  /** Whether the viewer may name this block for the whole family. The server decides in the end. */
  canRename?(fold: MarriedOut): boolean;
  /** Saves a title for everyone, or with null takes the stored one away. Resolves to what went wrong in words, or ''. */
  onRename?(fold: MarriedOut, title: string | null): Promise<string>;
  /** Profile id to the names of people who still have to agree, as the database returned them. */
  waiting?: Map<string, string>;
}

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 2.2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const GENERATIONS: Record<number, 'greatGrandparents' | 'grandparents' | 'parents' | 'children' | 'grandchildren' | 'greatGrandchildren'> = {
  [-3]: 'greatGrandparents',
  [-2]: 'grandparents',
  [-1]: 'parents',
  1: 'children',
  2: 'grandchildren',
  3: 'greatGrandchildren',
};

export const TreeCanvas = forwardRef<CanvasHandle, Props>(function TreeCanvas(props, ref) {
  const { data, graph, layout, viewerId, kin, lang, selectedId, path, pickedId, onPick, onBackground, waiting, folds = [], openFolds, onToggleFold, canRename, onRename } = props;
  const [renaming, setRenaming] = useState<{ id: string; draft: string; busy: boolean; error: string } | null>(null);

  const wrap = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const view = useRef({ x: 0, y: 0, k: 1 });
  const frameId = useRef(0);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const insets = useRef(props.insets);
  insets.current = props.insets;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const apply = useCallback(() => {
    const { x, y, k } = view.current;
    if (!wrap.current || !world.current || !rail.current) return;
    world.current.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    rail.current.style.transform = `translateY(${y}px)`;
    rail.current.style.setProperty('--k', String(k));
    let dot = 38 * k;
    while (dot < 24) dot *= 2;
    wrap.current.style.backgroundSize = `${dot}px ${dot}px`;
    wrap.current.style.backgroundPosition = `${x}px ${y}px`;
  }, []);

  /** Centre of the part of the canvas not covered by the panel or bars. */
  const visibleCentre = useCallback(() => {
    const el = wrap.current!;
    const { top, right, bottom, left } = insets.current;
    return {
      x: left + (el.clientWidth - left - right) / 2,
      y: top + (el.clientHeight - top - bottom) / 2,
      w: Math.max(120, el.clientWidth - left - right),
      h: Math.max(120, el.clientHeight - top - bottom),
    };
  }, []);

  const moveTo = useCallback(
    (cx: number, cy: number, k: number, animate = true) => {
      cancelAnimationFrame(frameId.current);
      const anchor = visibleCentre();
      const target = clamp(k, MIN_ZOOM, MAX_ZOOM);
      const start = { ...view.current };
      const from = { x: (anchor.x - start.x) / start.k, y: (anchor.y - start.y) / start.k };
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const duration = animate && !still ? 750 : 0;
      const began = performance.now();

      const step = (now: number) => {
        const t = duration ? Math.min(1, (now - began) / duration) : 1;
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const zoom = start.k * Math.pow(target / start.k, e);
        view.current = {
          k: zoom,
          x: anchor.x - (from.x + (cx - from.x) * e) * zoom,
          y: anchor.y - (from.y + (cy - from.y) * e) * zoom,
        };
        apply();
        if (t < 1) frameId.current = requestAnimationFrame(step);
      };
      step(began);
    },
    [apply, visibleCentre],
  );

  const frameBox = useCallback(
    (box: { minX: number; minY: number; maxX: number; maxY: number }, maxZoom: number, animate = true) => {
      const area = visibleCentre();
      const pad = 56;
      const k = Math.min((area.w - pad) / (box.maxX - box.minX), (area.h - pad) / (box.maxY - box.minY), maxZoom);
      moveTo((box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2, k, animate);
    },
    [moveTo, visibleCentre],
  );

  useImperativeHandle(
    ref,
    () => ({
      fit(animate = true) {
        const b = layoutRef.current.bounds;
        frameBox({ ...b, minY: b.minY - 90 }, 1, animate);
      },
      focus(id, animate = true) {
        const card = layoutRef.current.cards.get(id);
        if (!card) return;
        const k = view.current.k < 0.7 ? 0.95 : Math.min(view.current.k, 1.3);
        moveTo(card.x + CARD_W / 2, card.y + CARD_H / 2, k, animate);
      },
      frame(ids) {
        const cards = ids.map((id) => layoutRef.current.cards.get(id)).filter((c) => !!c);
        if (!cards.length) return;
        frameBox(
          {
            minX: Math.min(...cards.map((c) => c.x)),
            minY: Math.min(...cards.map((c) => c.y)),
            maxX: Math.max(...cards.map((c) => c.x)) + CARD_W,
            maxY: Math.max(...cards.map((c) => c.y)) + CARD_H,
          },
          1.05,
        );
      },
      zoomBy(factor) {
        const anchor = visibleCentre();
        const { x, y, k } = view.current;
        moveTo((anchor.x - x) / k, (anchor.y - y) / k, k * factor);
      },
    }),
    [frameBox, moveTo, visibleCentre],
  );

  // Drag to pan, pinch or scroll to zoom.
  useEffect(() => {
    const el = wrap.current!;

    const zoomAt = (sx: number, sy: number, factor: number) => {
      const { x, y, k } = view.current;
      const next = clamp(k * factor, MIN_ZOOM, MAX_ZOOM);
      view.current = { k: next, x: sx - ((sx - x) / k) * next, y: sy - ((sy - y) / k) * next };
    };

    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Typing in a name is not a drag of the tree.
      if (e.target instanceof Element && e.target.closest('.fold-rename')) return;
      if (pointers.current.size === 0) dragged.current = false;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      cancelAnimationFrame(frameId.current);
    };

    const onMove = (e: PointerEvent) => {
      const last = pointers.current.get(e.pointerId);
      if (!last) return;
      const rect = el.getBoundingClientRect();
      if (pointers.current.size === 1) {
        const dx = e.clientX - last.x;
        const dy = e.clientY - last.y;
        if (!dragged.current && Math.hypot(dx, dy) < 4) return;
        dragged.current = true;
        el.classList.add('is-dragging');
        view.current.x += dx;
        view.current.y += dy;
      } else if (pointers.current.size === 2) {
        const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        dragged.current = true;
        view.current.x += (e.clientX - last.x) / 2;
        view.current.y += (e.clientY - last.y) / 2;
        if (before > 0) zoomAt((e.clientX + other.x) / 2 - rect.left, (e.clientY + other.y) / 2 - rect.top, after / before);
      }
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      apply();
    };

    const onUp = (e: PointerEvent) => {
      pointers.current.delete(e.pointerId);
      if (pointers.current.size === 0) el.classList.remove('is-dragging');
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      cancelAnimationFrame(frameId.current);
      const rect = el.getBoundingClientRect();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0016)));
      apply();
    };

    el.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [apply]);

  const onPath = useMemo(() => new Set(path?.people ?? []), [path]);

  const pathSegments = useMemo(() => {
    if (!path) return [];
    const centre = (id: string) => {
      const c = layout.cards.get(id);
      return c ? { x: c.x + CARD_W / 2, y: c.y + AVATAR_CY } : null;
    };
    const out: string[] = [];
    path.edges.forEach((edge, i) => {
      const a = path.people[i];
      const b = path.people[i + 1];
      if (edge === 'spouse') {
        const ca = centre(a);
        const cb = centre(b);
        if (ca && cb) out.push(`M${ca.x},${ca.y}L${cb.x},${cb.y}`);
        return;
      }
      if (edge === 'step') {
        const link = layout.stepLinks.find((l) => (l.parentId === a && l.childId === b) || (l.parentId === b && l.childId === a));
        if (link) out.push(link.d);
        return;
      }
      const child = edge === 'up' ? a : b;
      const parent = edge === 'up' ? b : a;
      const link = layout.childLinks.get(child);
      const cp = centre(parent);
      if (!link || !cp) return;
      out.push(link.d);
      if (link.parents.length === 2) out.push(`M${link.from.x},${link.from.y}L${cp.x},${cp.y}`);
    });
    return out;
  }, [path, layout]);

  const viewerGen = layout.cards.get(viewerId)?.gen ?? 0;
  const viewerIsMe = viewerId === data.meId;
  const viewer = graph.byId.get(viewerId);

  return (
    <div
      ref={wrap}
      className={`canvas${path ? ' has-path' : ''}`}
      onClick={(e) => {
        if (!dragged.current && e.target === e.currentTarget) onBackground();
      }}
    >
      <div ref={world} className="world">
        <svg className="links" width="1" height="1" aria-hidden="true">
          {layout.couples.map((c) => (
            <g key={c.key} className={path && onPath.has(c.a) && onPath.has(c.b) ? '' : 'fades'}>
              <path className={`link ${c.kind === 'married' ? 'link-couple' : 'link-open'}`} d={`M${c.from.x},${c.from.y}L${c.to.x},${c.to.y}`} />
              {c.kind === 'married' && (
                <rect className="knot" x={c.knot.x - 4.5} y={c.knot.y - 4.5} width="9" height="9" transform={`rotate(45 ${c.knot.x} ${c.knot.y})`} />
              )}
              {c.kind === 'parted' && <circle className="knot-open" cx={c.knot.x} cy={c.knot.y} r="5.5" />}
              {c.kind === 'parted' && (
                <text className="link-note" x={(c.from.x + c.to.x) / 2} y={c.from.y - 10} textAnchor="middle">
                  {t(lang, 'noLonger')}
                </text>
              )}
              {c.kind === 'partner' && (
                <text className="link-note" x={(c.from.x + c.to.x) / 2} y={c.from.y - 10} textAnchor="middle">
                  {t(lang, 'partner')}
                </text>
              )}
            </g>
          ))}
          {layout.stepLinks.map((l) => (
            <path key={`${l.parentId}-${l.childId}`} className="link link-open fades" d={l.d} />
          ))}
          {[...layout.childLinks.values()].map((l) => (
            <path key={l.childId} className={`link fades${l.far ? ' link-far' : ''}`} d={l.d} />
          ))}
          {pathSegments.map((d, i) => (
            <path key={`${path!.from}-${path!.to}-${i}`} className="link-lit-under" d={d} />
          ))}
          {pathSegments.map((d, i) => (
            <path key={`${path!.from}-${path!.to}-${i}`} className="link-lit" d={d} />
          ))}
        </svg>

        {layout.labels.map((label) => {
          const family = data.families.find((f) => f.id === label.familyId);
          if (!family) return null;
          return (
            <div key={family.id} className="tree-label" style={{ transform: `translate(${label.x}px, ${label.y - 92}px)` }}>
              <span style={{ color: familyTextColor(family.color) }}>{/family$/i.test(family.name) ? family.name : `${family.name} family`}</span>
              {family.nativeName && <span className="tree-label-native">{family.nativeName}</span>}
            </div>
          );
        })}

        {folds.map((fold) => {
          const open = openFolds?.has(fold.id) ?? false;
          const anchor = layout.cards.get(fold.anchorId);
          if (!anchor) return null;
          if (!open) {
            return (
              <button
                key={fold.id}
                type="button"
                className="fold-pill"
                style={{ transform: `translate(${anchor.x + CARD_W + 8}px, ${anchor.y + AVATAR_CY - 18}px)` }}
                aria-expanded={false}
                aria-label={fill(lang, 'foldOpen', { name: foldName(fold, lang) })}
                onClick={() => {
                  if (!dragged.current) onToggleFold?.(fold.id);
                }}
              >
                <Icon name="down" />
                <span>{fill(lang, 'foldFamily', { name: foldName(fold, lang), n: String(fold.members.length) })}</span>
              </button>
            );
          }
          const placed = [fold.anchorId, ...fold.members].map((id) => layout.cards.get(id)).filter((card): card is CardPos => !!card);
          if (placed.length < 2) return null;
          const depth = folds.filter((other) => other.id !== fold.id && openFolds?.has(other.id) && other.members.includes(fold.anchorId) && layout.cards.has(other.anchorId)).length;
          const pad = 12 + depth * 18;
          const top = 22 + depth * 20;
          const x = Math.min(...placed.map((c) => c.x)) - pad;
          const y = Math.min(...placed.map((c) => c.y)) - top;
          const w = Math.max(...placed.map((c) => c.x)) + CARD_W + pad - x;
          const h = Math.max(...placed.map((c) => c.y)) + CARD_H + pad - y;
          return (
            <div key={fold.id}>
              <div className="fold-frame" style={{ transform: `translate(${x}px, ${y}px)`, width: w, height: h }} />
              {renaming?.id === fold.id ? (
                <form
                  className="fold-rename"
                  style={{ transform: `translate(${x + 12}px, ${y - 20}px)` }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const title = renaming.draft.trim();
                    if (!title || !onRename) return;
                    setRenaming({ ...renaming, busy: true, error: '' });
                    void onRename(fold, title).then((error) => setRenaming(error ? { ...renaming, busy: false, error } : null));
                  }}
                >
                  <label>
                    <span>{t(lang, 'blockNameLabel')}</span>
                    <input
                      autoFocus
                      maxLength={80}
                      value={renaming.draft}
                      onChange={(e) => setRenaming({ ...renaming, draft: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setRenaming(null);
                      }}
                    />
                  </label>
                  <p className="hint">{t(lang, 'blockNameHint')}</p>
                  <div className="fold-rename-actions">
                    <button type="submit" className="button is-primary" disabled={renaming.busy || !renaming.draft.trim()}>
                      {renaming.busy ? t(lang, 'blockSaving') : t(lang, 'save')}
                    </button>
                    <button type="button" className="button" disabled={renaming.busy} onClick={() => setRenaming(null)}>
                      {t(lang, 'cancel')}
                    </button>
                    {fold.rowId && (
                      <button
                        type="button"
                        className="text-button"
                        disabled={renaming.busy}
                        onClick={() => {
                          setRenaming({ ...renaming, busy: true, error: '' });
                          void onRename?.(fold, null).then((error) => setRenaming(error ? { ...renaming, busy: false, error } : null));
                        }}
                      >
                        {t(lang, fold.manual ? 'blockRemove' : 'blockNameReset')}
                      </button>
                    )}
                  </div>
                  {renaming.error && (
                    <p className="error" role="alert">
                      {renaming.error}
                    </p>
                  )}
                </form>
              ) : (
                <div className="fold-head" style={{ transform: `translate(${x + 12}px, ${y - 14}px)`, zIndex: 2 + depth }}>
                  <button
                    type="button"
                    className="fold-title"
                    style={{ maxWidth: Math.max(160, w - 36) }}
                    aria-expanded={true}
                    aria-label={fill(lang, 'foldClose', { name: foldName(fold, lang) })}
                    onClick={() => {
                      if (!dragged.current) onToggleFold?.(fold.id);
                    }}
                  >
                    <Icon name="down" />
                    <span>{foldName(fold, lang)}</span>
                  </button>
                  {canRename?.(fold) && (
                    <button
                      type="button"
                      className="fold-edit"
                      aria-label={fill(lang, 'blockRename', { name: foldName(fold, lang) })}
                      onClick={() => {
                        if (!dragged.current) setRenaming({ id: fold.id, draft: fold.title ?? foldName(fold, lang), busy: false, error: '' });
                      }}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {data.people.map((p) => {
          const pos = layout.cards.get(p.id);
          if (!pos) return null;
          const visible = canSee(data, graph, viewerId, p, 'identity');
          const k = kin.get(p.id);
          const years =
            visible && isDeceased(p) && canSee(data, graph, viewerId, p, 'personal')
              ? [yearOf(p.birthDate), yearOf(p.deathDate)].map((y) => y ?? '?').join(' – ')
              : null;
          const classes = [
            'card',
            p.id === selectedId && 'is-selected',
            p.id === viewerId && 'is-viewer',
            p.id === pickedId && 'is-picked',
            path && (onPath.has(p.id) ? 'is-on-path' : 'is-dim'),
          ]
            .filter(Boolean)
            .join(' ');
          const relation = shortLabel(k, lang);
          return (
            <button
              key={p.id}
              type="button"
              className={classes}
              style={{ transform: `translate(${pos.x}px, ${pos.y}px)`, width: CARD_W, height: CARD_H }}
              aria-label={visible ? `${fullName(p)}${relation ? `, ${relation}` : ''}` : t(lang, 'privateProfile')}
              onClick={() => {
                if (!dragged.current) onPick(p.id);
              }}
            >
              <Avatar person={p} size={AVATAR} hidden={!visible} colors={ringColors(p, data.families)} />
              <span className="card-name">{visible ? p.given || t(lang, 'unnamed') : t(lang, 'privateShort')}</span>
              <span className="card-sub">{visible ? (years ?? p.surname) : t(lang, 'familyOnly')}</span>
              {relation && (
                <span className="card-rel" title={relation}>
                  {relation}
                </span>
              )}
              {waiting?.get(p.id) && <span className="card-rel card-wait">{fill(lang, 'waitAgree', { name: waiting.get(p.id)! })}</span>}
            </button>
          );
        })}
      </div>

      <div ref={rail} className="rail" aria-hidden="true">
        {layout.rows.map((row) => {
          const diff = row.gen - viewerGen;
          const text = diff === 0 ? (viewerIsMe ? t(lang, 'you') : (viewer?.given ?? '')) : GENERATIONS[diff] ? t(lang, GENERATIONS[diff]) : '';
          if (!text) return null;
          return (
            <span key={row.gen} className={`rail-label${diff === 0 ? ' is-own' : ''}`} style={{ top: `calc(var(--k) * ${row.y - 16}px)` }}>
              {text}
            </span>
          );
        })}
      </div>
    </div>
  );
});
