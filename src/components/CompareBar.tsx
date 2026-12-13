import type { Lang } from '../types';
import { fullName, type Graph } from '../lib/graph';
import { shortLabel, stepWord, type Kinship } from '../lib/kinship';
import { Icon } from './Icon';

export type Compare =
  | { step: 'off' }
  | { step: 'first' }
  | { step: 'second'; a: string }
  | { step: 'shown'; a: string; b: string };

interface Props {
  graph: Graph;
  compare: Compare;
  /** b as seen from a: "b is a's …". */
  forward: Kinship | null;
  /** a as seen from b. */
  backward: Kinship | null;
  lang: Lang;
  /** Whether the viewer may see this person's name. */
  named(id: string): boolean;
  onSwap(): void;
  onClose(): void;
  onSelect(id: string): void;
}

export function CompareBar({ graph, compare, forward, backward, lang, named, onSwap, onClose, onSelect }: Props) {
  if (compare.step === 'off') return null;
  const name = (id: string) => (named(id) && graph.byId.get(id)?.given) || 'this person';
  const whole = (id: string) => (named(id) ? fullName(graph.byId.get(id)!) : 'A private profile');

  let content;
  if (compare.step === 'first') {
    content = <p className="compare-prompt">Tap the first person.</p>;
  } else if (compare.step === 'second') {
    content = <p className="compare-prompt">Now tap the person to compare {name(compare.a)} with.</p>;
  } else if (!forward) {
    content = (
      <p className="compare-prompt">
        {name(compare.a)} and {name(compare.b)} are not connected in this tree yet.
      </p>
    );
  } else {
    const a = graph.byId.get(compare.a)!;
    const b = graph.byId.get(compare.b)!;
    content = (
      <>
        <p className="compare-line">
          <button type="button" className="link-button" onClick={() => onSelect(b.id)}>{whole(b.id)}</button> is{' '}
          <button type="button" className="link-button" onClick={() => onSelect(a.id)}>{named(a.id) ? fullName(a) : 'a private profile'}</button>’s
        </p>
        <p className="compare-term">
          <span className="kin-hindi">{forward.named ? shortLabel(forward, lang) : lang === 'hi' ? forward.hi : forward.descEn}</span>
        </p>
        <ol className="compare-steps">
          <li>{name(a.id)}</li>
          {forward.steps.map((s, i) => (
            <li key={i}>
              <span className="step-word">{stepWord(s, lang)}</span> {name(s.to)}
            </li>
          ))}
        </ol>
        {backward && (
          <p className="compare-back">
            And {name(a.id)} is {name(b.id)}’s <strong>{backward.named ? shortLabel(backward, lang) : backward.descEn}</strong>
            <button type="button" className="bar-button is-small" onClick={onSwap}>
              <Icon name="swap" size={15} /> Swap
            </button>
          </p>
        )}
      </>
    );
  }

  return (
    <section className="compare" aria-live="polite" aria-label="How two people are related">
      <button type="button" className="icon-button compare-close" onClick={onClose} aria-label="Stop comparing">
        <Icon name="close" />
      </button>
      {content}
    </section>
  );
}
