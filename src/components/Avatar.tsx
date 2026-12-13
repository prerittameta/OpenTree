import type { Person } from '../types';
import { isDeceased } from '../lib/graph';
import { Icon } from './Icon';

/** How many --tint colours tokens.css holds. */
const TINTS = 8;

function tintFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return `var(--tint-${(h % TINTS) + 1})`;
}

function initials(p: Person) {
  const text = `${p.given.trim().charAt(0)}${p.surname.trim().charAt(0)}`.toUpperCase();
  return text || '?';
}

/** A ring of marigolds, the way a photo of someone who has passed is garlanded at home. */
function Garland({ size }: { size: number }) {
  const r = size / 2 + 4;
  const box = size + 20;
  const count = Math.round((2 * Math.PI * r) / 8.5);
  return (
    <svg className="garland" width={box} height={box} viewBox={`${-box / 2} ${-box / 2} ${box} ${box}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * 2 * Math.PI;
        return <circle key={i} cx={Math.cos(a) * r} cy={Math.sin(a) * r} r={i % 2 ? 3.4 : 4} />;
      })}
    </svg>
  );
}

interface Props {
  person: Person;
  size: number;
  /** Colours of the families this person belongs to, as CSS values. */
  colors?: string[];
  /** The viewer may not see this person's name and photo. */
  hidden?: boolean;
}

export function Avatar({ person, size, colors = [], hidden }: Props) {
  const ring =
    colors.length > 1
      ? `conic-gradient(from 90deg, ${colors[0]} 0 50%, ${colors[1]} 50% 100%)`
      : (colors[0] ?? 'var(--ring-none)');
  const passed = isDeceased(person) && !hidden;

  return (
    <span className={`avatar${passed ? ' avatar-passed' : ''}`} style={{ width: size, height: size, background: ring }}>
      <span className="avatar-face" style={{ background: hidden ? 'var(--avatar-locked)' : tintFor(person.id), fontSize: size * 0.36 }}>
        {hidden ? <Icon name="lock" size={size * 0.34} /> : person.photo ? <img src={person.photo} alt="" draggable={false} /> : initials(person)}
      </span>
      {passed && <Garland size={size} />}
    </span>
  );
}
