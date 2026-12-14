import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { formatStoredDate, interpretDateInput, isoOf, isFullIsoDate, monthCells, monthTitle, shiftMonth, WEEKDAY_LABELS } from '../lib/dateField';

interface Props {
  label: string;
  /** What is stored today: YYYY-MM-DD, a legacy partial date, or empty. */
  value: string;
  /** The date as it was when editing started. A partial value is kept only while the text is unchanged. */
  original: string;
  onChange(stored: string, valid: boolean): void;
}

function partsOf(stored: string): { year: number; month: number } | null {
  if (!isFullIsoDate(stored)) return null;
  const [year, month] = stored.split('-').map(Number);
  return { year, month };
}

export function DateField({ label, value, original, onChange }: Props) {
  const popId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(() => formatStoredDate(value));
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const today = new Date();
  const seen = partsOf(value) ?? { year: today.getFullYear(), month: today.getMonth() + 1 };
  const [view, setView] = useState(seen);
  const [focus, setFocus] = useState(() => (isFullIsoDate(value) ? value : isoOf(today.getFullYear(), today.getMonth() + 1, today.getDate())));

  useEffect(() => {
    setText(formatStoredDate(value));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const position = () => {
      const row = root.current?.querySelector('.date-field-row');
      if (!row) return;
      const rect = row.getBoundingClientRect();
      const height = 360;
      const below = window.innerHeight - rect.bottom;
      const top = below > height ? rect.bottom + 4 : Math.max(8, rect.top - height - 4);
      setPlace({ top, left: Math.min(rect.left, window.innerWidth - 292) });
    };
    position();
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[data-focused="true"]')?.focus();
  }, [open, focus, view.year, view.month]);

  const apply = (next: string) => {
    const read = interpretDateInput(next, original);
    setText(next);
    if (read.valid) onChange(read.stored, true);
    else onChange(value, false);
  };

  const pick = (year: number, month: number, day: number) => {
    const iso = isoOf(year, month, day);
    setText(formatStoredDate(iso));
    onChange(iso, true);
    setOpen(false);
  };

  const moveFocus = (byDays: number) => {
    const [y, m, d] = focus.split('-').map(Number);
    const date = new Date(y, m - 1, d + byDays);
    const next = isoOf(date.getFullYear(), date.getMonth() + 1, date.getDate());
    setFocus(next);
    setView({ year: date.getFullYear(), month: date.getMonth() + 1 });
  };

  const onGridKey = (event: ReactKeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in step) {
      event.preventDefault();
      moveFocus(step[event.key]);
      return;
    }
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const shifted = shiftMonth(view.year, view.month, event.key === 'PageUp' ? -1 : 1);
      setView(shifted);
      const day = Number(focus.slice(-2));
      const date = new Date(shifted.year, shifted.month - 1, Math.min(day, 28));
      setFocus(isoOf(date.getFullYear(), date.getMonth() + 1, date.getDate()));
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const [y, m, d] = focus.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      const monday = (date.getDay() + 6) % 7;
      moveFocus(event.key === 'Home' ? -monday : 6 - monday);
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      const [y, m, d] = focus.split('-').map(Number);
      pick(y, m, d);
    }
  };

  const cells = monthCells(view.year, view.month);
  const todayIso = isoOf(today.getFullYear(), today.getMonth() + 1, today.getDate());

  return (
    <div className="field date-field" ref={root}>
      <span id={`${popId}-label`}>{label}</span>
      <div className="date-field-row">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="DD-MM-YYYY"
          aria-labelledby={`${popId}-label`}
          aria-expanded={open}
          aria-controls={popId}
          value={text}
          onChange={(e) => apply(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && open) {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
            if (e.key === 'ArrowDown' && e.altKey) {
              e.preventDefault();
              setOpen(true);
            }
          }}
        />
        <button
          type="button"
          className="date-cal-button"
          aria-label={`Open the calendar for ${label}`}
          aria-expanded={open}
          aria-controls={popId}
          onClick={() => {
            const from = partsOf(value);
            if (from) setView(from);
            setOpen((was) => !was);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M3 10h18M8 3v4M16 3v4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="date-pop" id={popId} role="dialog" aria-modal="false" aria-label={label} style={{ top: place.top, left: place.left }} onKeyDown={onGridKey}>
          <div className="date-pop-nav">
            <button type="button" className="date-nav" aria-label="Previous month" onClick={() => setView((v) => shiftMonth(v.year, v.month, -1))}>
              ‹
            </button>
            <p className="date-pop-title">{monthTitle(view.year, view.month)}</p>
            <button type="button" className="date-nav" aria-label="Next month" onClick={() => setView((v) => shiftMonth(v.year, v.month, 1))}>
              ›
            </button>
          </div>
          <div className="date-grid" role="grid" aria-label={monthTitle(view.year, view.month)}>
            {WEEKDAY_LABELS.map((name) => (
              <span key={name} className="date-weekday" aria-hidden="true">
                {name}
              </span>
            ))}
            {cells.map((cell) => {
              const iso = isoOf(cell.year, cell.month, cell.day);
              const selected = value === iso;
              return (
                <button
                  key={iso}
                  type="button"
                  role="gridcell"
                  className={`date-day${cell.inMonth ? '' : ' is-out'}${iso === todayIso ? ' is-today' : ''}${selected ? ' is-selected' : ''}`}
                  tabIndex={iso === focus ? 0 : -1}
                  data-focused={iso === focus ? 'true' : undefined}
                  aria-selected={selected}
                  aria-label={`${cell.day} ${monthTitle(cell.year, cell.month)}`}
                  onClick={() => pick(cell.year, cell.month, cell.day)}
                  onFocus={() => setFocus(iso)}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
          <div className="date-pop-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => {
                const now = new Date();
                pick(now.getFullYear(), now.getMonth() + 1, now.getDate());
              }}
            >
              Today
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setText('');
                onChange('', true);
                setOpen(false);
              }}
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
