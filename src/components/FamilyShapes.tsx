import { useState } from 'react';
import type { Store } from '../lib/backend';
import { Refusal } from '../lib/backend';
import { fullName, type Graph } from '../lib/graph';
import { canSee } from '../lib/privacy';
import { explain } from '../lib/remote';
import { useLanguage } from '../lib/i18n';
import type { Person, TreeData } from '../types';

/** Names the database returned for people who were asked about this profile. */
export function HoldNote({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <p className="hold-note">
      <strong>Waiting for {names.join(' and ')} to agree</strong>
      This profile stays hidden from them until they agree.
    </p>
  );
}

interface Props {
  data: TreeData;
  graph: Graph;
  /** Whose eyes the tree is seen through. */
  viewerId: string;
  person: Person;
  /** True when this viewer may change the profile. */
  editable: boolean;
  nameOf(id: string): string;
  store: Store;
  /** Read the tree again after a change that went through. */
  onChanged(): Promise<void>;
}

const HOW = [
  ['divorce', 'Divorce'],
  ['separation', 'Separation'],
] as const;

/**
 * Recording a marriage that ended, a step-parent, and the order of children.
 * The server decides who may. A refusal is shown in its own words.
 */
export function FamilyShapes({ data, graph, viewerId, person, editable, nameOf, store, onChanged }: Props) {
  const { lang } = useLanguage();
  const unions = data.unions.filter((u) => u.a === person.id || u.b === person.id);
  const children = graph.children.get(person.id) ?? [];
  const viewerIsParent = person.id === viewerId;
  const viewerIsChild = (graph.parents.get(viewerId) ?? []).includes(person.id);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState(children);
  const [stepId, setStepId] = useState('');
  const [childId, setChildId] = useState(children[0] ?? '');

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNote('');
    try {
      await work();
      await onChanged();
    } catch (caught) {
      if (caught instanceof Refusal && caught.code === '42501') {
        setError('You are not allowed to change this.');
      } else {
        setError(explain(caught));
      }
    } finally {
      setBusy(false);
    }
  };

  const endUnion = (unionId: string, how: 'divorce' | 'separation') =>
    run(async () => {
      const marriedOn = data.unions.find((u) => u.id === unionId)?.marriedOn ?? null;
      const args = { target_union: unionId, new_kind: 'married', new_married_on: marriedOn, new_ended_by: how, new_ended_on: null };
      try {
        await store.call('set_union', args);
        setNote('Saved.');
      } catch (caught) {
        if (!(caught instanceof Refusal) || caught.code !== '42501') throw caught;
        await store.call('ask_to_change_union', args);
        setNote('A request was sent. Nothing changes until they agree.');
      }
    });

  return (
    <section className="section">
      <h3>Marriages and children</h3>
      {unions.map((u) => {
        const other = u.a === person.id ? u.b : u.a;
        const how = u.endedHow === 'divorce' ? 'Divorce' : u.endedHow === 'separation' ? 'Separation' : u.endedHow === 'death' ? 'Death' : null;
        return (
          <div key={u.id} className="shape-row">
            <p>
              {u.married === false ? 'Partner' : u.married === true ? 'Marriage' : 'Couple'} with {nameOf(other)}
              {u.ended === 'parted' && !how && ' · No longer together'}
              {how && ` · Ended by ${how.toLowerCase()}`}
            </p>
            {editable && !u.ended && u.married !== false && (
              <div className="chips">
                {HOW.map(([value, label]) => (
                  <button key={value} type="button" className="chip" disabled={busy} onClick={() => endUnion(u.id, value)}>
                    Ended by {label.toLowerCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {(viewerIsParent || viewerIsChild) && children.length > 1 && (
        <div className="shape-row">
          <h3>Order of brothers and sisters</h3>
          <p className="hint">Eldest first. Drag them into order, then save. A child with no place yet is just “brother” or “sister”.</p>
          <ol className="sibling-order">
            {order.map((id, index) => {
              const child = graph.byId.get(id);
              const place = child?.places?.[person.id];
              const elder = place === 1;
              const younger = place !== undefined && place > 1;
              const word =
                child?.gender === 'f'
                  ? elder
                    ? 'Elder sister'
                    : younger
                      ? 'Younger sister'
                      : 'Sister'
                  : elder
                    ? 'Elder brother'
                    : younger
                      ? 'Younger brother'
                      : 'Brother';
              const hindi =
                child?.gender === 'f'
                  ? elder
                    ? 'बड़ी बहन'
                    : younger
                      ? 'छोटी बहन'
                      : 'बहन'
                  : elder
                    ? 'बड़े भाई'
                    : younger
                      ? 'छोटे भाई'
                      : 'भाई';
              return (
                <li
                  key={id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/plain', String(index))}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const from = Number(e.dataTransfer.getData('text/plain'));
                    if (!Number.isInteger(from) || from === index) return;
                    const next = [...order];
                    const [moved] = next.splice(from, 1);
                    next.splice(index, 0, moved);
                    setOrder(next);
                  }}
                >
                  <span className="place">{place ? place : '–'}</span>
                  <span>
                    <b>{nameOf(id)}</b>
                    <small>
                      {lang === 'hi' ? hindi : word}
                    </small>
                  </span>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            className="button is-primary"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await store.call('set_sibling_order', { parent_id: person.id, children: order });
                setNote('The order was saved.');
              })
            }
          >
            Save order
          </button>
        </div>
      )}

      {editable && (
        <div className="shape-row">
          <h3>Step-parent</h3>
          <p className="hint">Someone already in the tree, not married to the parent. No marriage line is drawn.</p>
          <label className="field">
            <span>Child</span>
            <select value={childId} onChange={(e) => setChildId(e.target.value)}>
              {children.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Step-parent</span>
            <select value={stepId} onChange={(e) => setStepId(e.target.value)}>
              <option value="">Choose</option>
              {data.people
                .filter((p) => p.id !== person.id && p.id !== childId && !(graph.parents.get(childId) ?? []).includes(p.id))
                .filter((p) => canSee(data, graph, viewerId, p, 'identity'))
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p)}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="button"
            className="button"
            disabled={busy || !childId || !stepId}
            onClick={() =>
              run(async () => {
                await store.call('add_step_parent', { child_id: childId, step_parent_id: stepId });
                setNote('The step-parent was added.');
              })
            }
          >
            Add step-parent
          </button>
        </div>
      )}
      {note && <p className="hint">{note}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
