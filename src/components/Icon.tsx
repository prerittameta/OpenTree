const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-4-4',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  me: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 0 0 0-6z',
  relation: 'M6 15a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM18 3a3 3 0 1 0 0 6a3 3 0 0 0 0-6zM8.2 15.8l7.6-7.6',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  down: 'M6 9l6 6 6-6',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7z',
  back: 'M10 6l-6 6 6 6M4 12h16',
  copy: 'M9 9h11v11H9zM15 5V4H4v11h1',
} as const;

export type IconName = keyof typeof PATHS;

/** The logo: the same drawing as public/favicon.svg, in the colours of the theme. */
export function BrandMark({ size }: { size: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect className="brand-tile" width="32" height="32" rx="8" />
      <path className="brand-branch" d="M16 9v6M16 15C16 20 8 18 8 24M16 15C16 20 24 18 24 24M16 15v9" />
      <circle className="brand-leaf" cx="16" cy="7.5" r="3" />
      <circle className="brand-leaf-teal" cx="8" cy="25" r="2.4" />
      <circle className="brand-leaf" cx="16" cy="25" r="2.4" />
      <circle className="brand-leaf-marigold" cx="24" cy="25" r="2.4" />
    </svg>
  );
}

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === 'more' ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
