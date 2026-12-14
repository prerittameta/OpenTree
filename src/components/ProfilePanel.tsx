import { useState, type ReactNode } from 'react';
import type { Store } from '../lib/backend';
import { createInvitation, formatDay, INVITATION_DAYS, mayInvite, mayRemove, removalWords, removePerson, type Issued } from '../lib/family';
import type { FieldGroup, Gender, Lang, Person, TreeData, Visibility } from '../types';
import { ageOf, birthdayOf, dayMonthOf, fullName, isDeceased, siblingsOf, yearOf, type Graph } from '../lib/graph';
import { shortLabel, type Kinship } from '../lib/kinship';
import { GROUP_LABEL, LEVEL_LABEL, LEVELS, canEdit, canSee, levelFor } from '../lib/privacy';
import { storedTime } from '../lib/remote';
import type { NewRelative, RelativeKind } from '../lib/store';
import { ringColors } from '../lib/theme';
import { DateField } from './DateField';
import { FamilyShapes, HoldNote } from './FamilyShapes';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useAction } from './useAction';

interface Props {
  data: TreeData;
  graph: Graph;
  viewerId: string;
  person: Person;
  /** How this person is related to the viewer. */
  kin: Kinship | undefined;
  lang: Lang;
  startEditing: boolean;
  onClose(): void;
  onSelect(id: string): void;
  /** Saves the edited profile. Resolves to one line for each part the server refused; none means all was saved. */
  onSave(person: Person): Promise<string[]>;
  /** Adds a relative. Resolves to what went wrong in plain words, or null when the relative was added. */
  onAdd(kind: RelativeKind, draft: NewRelative): Promise<string | null>;
  onShowPath(): void;
  onViewAs(): void;
  /** Where invitations and removals go. */
  store: Store;
  /** The person was removed; the tree needs reading again. */
  onRemoved(name: string): void;
  /** People the database says were asked to agree to this profile. */
  waitingNames?: string[];
  /** Read the tree again after a marriage, a step-parent or an order was saved. */
  onChanged(): Promise<void>;
}

type TextField = keyof Pick<
  Person,
  | 'given' | 'surname' | 'maidenName' | 'nativeName' | 'nickname' | 'birthDate' | 'birthTime' | 'birthPlace' | 'deathDate'
  | 'occupation' | 'city' | 'bio' | 'gotra' | 'kuldevta' | 'nativeVillage' | 'rashi' | 'nakshatra'
  | 'bloodGroup' | 'phone' | 'whatsapp' | 'email' | 'instagram' | 'facebook' | 'linkedin'
>;

interface FieldSpec {
  key: TextField;
  label: string;
  hint?: string;
  long?: boolean;
}

const FIELDS: Record<FieldGroup, FieldSpec[]> = {
  identity: [
    { key: 'given', label: 'First name' },
    { key: 'surname', label: 'Surname' },
    { key: 'maidenName', label: 'Surname before marriage' },
    { key: 'nativeName', label: 'Name in your own script', hint: 'अर्जुन शर्मा' },
    { key: 'nickname', label: 'Name at home', hint: 'Chintu' },
  ],
  about: [
    { key: 'occupation', label: 'Work' },
    { key: 'city', label: 'Lives in' },
    { key: 'bio', label: 'A few lines about them', long: true },
  ],
  heritage: [
    { key: 'gotra', label: 'Gotra' },
    { key: 'kuldevta', label: 'Kuldevta or kuldevi' },
    { key: 'nativeVillage', label: 'Native village' },
    { key: 'rashi', label: 'Rashi' },
    { key: 'nakshatra', label: 'Nakshatra' },
  ],
  birthday: [
    { key: 'birthDate', label: 'Date of birth' },
    { key: 'birthTime', label: 'Time of birth', hint: '05:30, on a 24-hour clock' },
    { key: 'birthPlace', label: 'Place of birth', hint: 'Town or city' },
  ],
  personal: [{ key: 'bloodGroup', label: 'Blood group', hint: 'B+' }],
  contact: [
    { key: 'phone', label: 'Phone', hint: '+91 …' },
    { key: 'whatsapp', label: 'WhatsApp number' },
    { key: 'email', label: 'Email' },
    { key: 'instagram', label: 'Instagram', hint: 'username' },
    { key: 'facebook', label: 'Facebook', hint: 'username or link' },
    { key: 'linkedin', label: 'LinkedIn', hint: 'username or link' },
  ],
};

const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];

const HIDDEN_NOTE: Record<Visibility, string> = {
  me: 'keeps this private',
  close: 'shares this with close family only',
  family: 'shares this only within their own family',
  linked: 'shares this with linked families',
};

async function squarePhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 240;
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 240, 240);
  return canvas.toDataURL('image/jpeg', 0.82);
}

const SOCIAL_SITES = { instagram: ['instagram.com'], facebook: ['facebook.com', 'fb.com'], linkedin: ['linkedin.com'] };

/**
 * Where a social account leads. What a relative typed is either a username or a
 * link to that same site. A link to anywhere else is not made into one: null.
 */
function socialLink(site: keyof typeof SOCIAL_SITES, value: string): string | null {
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (SOCIAL_SITES[site].includes(url.hostname.toLowerCase().replace(/^(www|m)\./, ''))) return `https://${url.host}${url.pathname}${url.search}`;
    } catch {
      // Not an address at all.
    }
    return null;
  }
  const handle = encodeURIComponent(value.replace(/^@/, ''));
  if (site === 'instagram') return `https://instagram.com/${handle}`;
  if (site === 'facebook') return `https://facebook.com/${handle}`;
  return `https://www.linkedin.com/in/${handle}`;
}

function Social({ site, value }: { site: keyof typeof SOCIAL_SITES; value: string }) {
  const link = socialLink(site, value);
  if (!link) return <>{value}</>;
  return (
    <a href={link} target="_blank" rel="noreferrer">
      {value}
    </a>
  );
}

/** An address that is only an address: nothing after it that an email app would read as more recipients or a message. */
const PLAIN_EMAIL = /^[^\s@?&#%,;:<>"]+@[^\s@?&#%,;:<>"]+\.[^\s@?&#%,;:<>"]+$/;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ProfilePanel(props: Props) {
  const { data, graph, viewerId, person, kin, lang, onClose, onSelect } = props;
  const [mode, setMode] = useState<'view' | 'edit' | RelativeKind>(props.startEditing ? 'edit' : 'view');
  const [draft, setDraft] = useState<Person>(person);
  const [error, setError] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  /** The last save went through in part: some groups were stored and some refused. */
  const [partly, setPartly] = useState(false);
  /** False while a date box holds text that is not a full date and not the untouched legacy value. */
  const [datesOk, setDatesOk] = useState({ birth: true, death: true });

  const viewer = graph.byId.get(viewerId);
  const isSelf = viewerId === person.id;
  const editable = canEdit(data, graph, viewerId, person);
  const sees = (group: FieldGroup) => canSee(data, graph, viewerId, person, group);
  const named = sees('identity');
  const colors = ringColors(person, data.families);
  const nameOf = (id: string) => {
    const p = graph.byId.get(id)!;
    return canSee(data, graph, viewerId, p, 'identity') ? p.given || 'Unnamed' : 'Private';
  };

  const parents = graph.parents.get(person.id) ?? [];
  const partners = graph.partners.get(person.id) ?? [];
  const children = graph.children.get(person.id) ?? [];
  const siblings = siblingsOf(graph, person.id);

  const header = (
    <header className="panel-head">
      <button type="button" className="icon-button panel-close" onClick={onClose} aria-label="Close profile">
        <Icon name="close" />
      </button>
      <Avatar person={mode === 'edit' ? draft : person} size={92} colors={colors} hidden={!named} />
      <div className="panel-title">
        <h2>{named ? fullName(person) : 'Private profile'}</h2>
        {named && person.nativeName && <p className="panel-native">{person.nativeName}</p>}
        {!!props.waitingNames?.length && <HoldNote names={props.waitingNames} />}
        {isSelf ? (
          <p className="panel-kin">{viewerId === data.meId ? 'This is you' : `You are viewing as ${person.given}`}</p>
        ) : kin ? (
          <p className={`panel-kin${kin.named ? '' : ' is-spelled'}`}>
            {kin.named ? <span className="kin-hindi">{shortLabel(kin, lang)}</span> : lang === 'hi' && <span className="kin-hindi">{kin.hi}</span>}
          </p>
        ) : (
          <p className="panel-kin">Not connected to {viewer?.given ?? 'you'} yet</p>
        )}
        {!isSelf && kin && (
          <p className="panel-chain">
            {viewer?.given}’s {kin.descEn}
          </p>
        )}
      </div>
    </header>
  );

  if (mode === 'edit') {
    const set = (key: TextField, value: string) => setDraft((d) => ({ ...d, [key]: value }));
    const setLevel = (group: FieldGroup, level: Visibility) => setDraft((d) => ({ ...d, visibility: { ...d.visibility, [group]: level } }));
    const save = async () => {
      if (!draft.given.trim()) return setError(['Add a first name to save.']);
      if (!datesOk.birth) return setError(['Write the date of birth as DD-MM-YYYY, or leave it empty.']);
      if (draft.birthTime?.trim() && !storedTime(draft.birthTime)) return setError(['Write the time of birth as 05:30, on a 24-hour clock.']);
      if (!datesOk.death) return setError(['Write the date of passing as DD-MM-YYYY, or leave it empty.']);
      const clean: Person = { ...draft };
      const bag = clean as unknown as Record<string, string | undefined>;
      for (const group of GROUPS) {
        for (const { key } of FIELDS[group]) {
          const value = bag[key]?.trim();
          if (value || key === 'given' || key === 'surname') bag[key] = value ?? '';
          else delete bag[key];
        }
      }
      if (isDeceased(clean)) clean.deceased = true;
      else {
        delete clean.deceased;
        delete clean.deathDate;
      }
      setSaving(true);
      setError([]);
      try {
        const refused = await props.onSave(clean);
        setPartly(refused.length > 0);
        if (refused.length) setError(['Not saved:', ...refused]);
        else setMode('view');
      } catch {
        setError(['Could not reach the server, so nothing was saved. Check your connection and try again.']);
      } finally {
        setSaving(false);
      }
    };
    // Recording a passing opens the age and blood group to the family, so the server takes it only from someone who already sees them.
    const mayRecordPassing = isDeceased(person) || sees('personal');

    return (
      <aside className="panel" aria-label={`Edit ${fullName(person)}`}>
        {header}
        <div className="panel-body">
          <label className="photo-pick">
            <Icon name="camera" />
            {draft.photo ? 'Change photo' : 'Add a photo'}
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const photo = await squarePhoto(file);
                  setDraft((d) => ({ ...d, photo }));
                } catch {
                  setError(['That file could not be read as a picture. Try a JPEG or PNG.']);
                }
              }}
            />
          </label>
          {draft.photo && (
            <button type="button" className="text-button" onClick={() => setDraft((d) => ({ ...d, photo: undefined }))}>
              Remove photo
            </button>
          )}

          {GROUPS.map((group) => !sees(group) ? (
            <p key={group} className="locked">
              <Icon name="lock" size={15} />
              {GROUP_LABEL[group]}: {person.given || 'this person'} {HIDDEN_NOTE[levelFor(person, group)]}, so you cannot change it here.
            </p>
          ) : group === 'birthday' && !sees('personal') ? (
            <p key={group} className="locked">
              <Icon name="lock" size={15} />
              {GROUP_LABEL[group]}: only someone who can also see {person.given || 'this person'}’s year of birth can change the date, time or place.
            </p>
          ) : (
            <fieldset key={group} className="edit-group">
              <legend>{GROUP_LABEL[group]}</legend>
              <label className="who">
                <Icon name="eye" size={15} />
                <span>Who can see this</span>
                <select value={levelFor(draft, group)} onChange={(e) => setLevel(group, e.target.value as Visibility)}>
                  {LEVELS.filter((l) => group !== 'identity' || l === 'family' || l === 'linked').map((l) => (
                    <option key={l} value={l}>
                      {LEVEL_LABEL[l]}
                    </option>
                  ))}
                </select>
              </label>
              {group === 'personal' && <p className="hint">Birth year and age follow this setting too.</p>}

              {FIELDS[group].map((f) =>
                f.key === 'birthDate' ? (
                  <DateField
                    key={f.key}
                    label={f.label}
                    value={draft.birthDate ?? ''}
                    original={person.birthDate ?? ''}
                    onChange={(stored, valid) => {
                      setDatesOk((ok) => ({ ...ok, birth: valid }));
                      if (valid) set('birthDate', stored);
                    }}
                  />
                ) : (
                  <label key={f.key} className="field">
                    <span>{f.label}</span>
                    {f.long ? (
                      <textarea rows={3} value={draft[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                    ) : (
                      <input type="text" value={draft[f.key] ?? ''} placeholder={f.hint} onChange={(e) => set(f.key, e.target.value)} />
                    )}
                  </label>
                ),
              )}

              {group === 'identity' && (
                <>
                  <label className="field">
                    <span>Gender</span>
                    <select value={draft.gender} onChange={(e) => setDraft((d) => ({ ...d, gender: e.target.value as Gender }))}>
                      <option value="m">Male</option>
                      <option value="f">Female</option>
                      <option value="o">Other</option>
                    </select>
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={isDeceased(draft)} disabled={!mayRecordPassing} onChange={(e) => setDraft((d) => ({ ...d, deceased: e.target.checked, deathDate: e.target.checked ? d.deathDate : undefined }))} />
                    <span>Has passed away</span>
                  </label>
                  {!mayRecordPassing && <p className="hint">Only someone who can see {person.given || 'this person'}’s age and blood group can record that they have passed away.</p>}
                  {isDeceased(draft) && (
                    <DateField
                      label="Date of passing"
                      value={draft.deathDate ?? ''}
                      original={person.deathDate ?? ''}
                      onChange={(stored, valid) => {
                        setDatesOk((ok) => ({ ...ok, death: valid }));
                        if (valid) set('deathDate', stored);
                      }}
                    />
                  )}
                </>
              )}
            </fieldset>
          ))}

        </div>
        <footer className="panel-foot">
          {error.length > 0 && (
            <div className="error" role="alert">
              {error.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
          <button type="button" className="button" disabled={saving} onClick={() => { setDraft(person); setDatesOk({ birth: true, death: true }); setMode('view'); setError([]); setPartly(false); }}>
            {partly ? 'Done' : 'Cancel'}
          </button>
          <button type="button" className="button is-primary" disabled={saving} onClick={save}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </footer>
      </aside>
    );
  }

  if (mode !== 'view') {
    return (
      <aside className="panel" aria-label={`Add a relative of ${fullName(person)}`}>
        {header}
        <AddRelative kind={mode} person={person} graph={graph} nameOf={nameOf} onCancel={() => setMode('view')} onAdd={(d) => props.onAdd(mode, d)} />
      </aside>
    );
  }

  const age = ageOf(person);
  const birthYear = yearOf(person.birthDate);
  const dayMonth = birthdayOf(person);
  const waDigits = (person.whatsapp ?? '').replace(/\D/g, '');

  const section = (group: FieldGroup, rows: ReactNode[]) => {
    const shown = rows.filter(Boolean);
    const level = levelFor(person, group);
    if (!sees(group)) {
      return (
        <section key={group} className="section is-hidden">
          <h3>{GROUP_LABEL[group]}</h3>
          <p className="locked">
            <Icon name="lock" size={15} />
            {person.given || 'This person'} {HIDDEN_NOTE[level]}.
          </p>
        </section>
      );
    }
    if (!shown.length) return null;
    return (
      <section key={group} className="section">
        <h3>
          {GROUP_LABEL[group]}
          {editable && <span className="level">{LEVEL_LABEL[level]}</span>}
        </h3>
        <dl>{shown}</dl>
      </section>
    );
  };

  const people = (label: string, list: string[]) =>
    list.length > 0 && (
      <div className="kin-row">
        <span className="kin-row-label">{label}</span>
        <span className="chips">
          {list.map((id) => (
            <button key={id} type="button" className="chip" onClick={() => onSelect(id)}>
              {nameOf(id)}
            </button>
          ))}
        </span>
      </div>
    );

  return (
    <aside className="panel" aria-label={named ? fullName(person) : 'Private profile'}>
      {header}
      <div className="panel-body">
        <div className="actions">
          {!isSelf && kin && (
            <button type="button" className="button is-primary" onClick={props.onShowPath}>
              <Icon name="relation" /> Show how we are related
            </button>
          )}
          {!isSelf && named && (
            <button type="button" className="button" onClick={props.onViewAs}>
              <Icon name="eye" /> See the tree as {person.given}
            </button>
          )}
          {editable && (
            <button type="button" className="button" onClick={() => { setDraft(person); setDatesOk({ birth: true, death: true }); setError([]); setMode('edit'); }}>
              <Icon name="edit" /> Edit
            </button>
          )}
        </div>

        {named &&
          section('identity', [
            person.nickname && <Row key="n" label="Name at home">{person.nickname}</Row>,
            person.maidenName && <Row key="m" label="Before marriage">{person.maidenName}</Row>,
            isDeceased(person) && <Row key="d" label="Passed away">{person.deathDate ? (dayMonthOf(person.deathDate) ? `${dayMonthOf(person.deathDate)} ${yearOf(person.deathDate)}` : yearOf(person.deathDate)) : 'Date not recorded'}</Row>,
          ])}
        {named &&
          section('about', [
            person.occupation && <Row key="o" label="Work">{person.occupation}</Row>,
            person.city && <Row key="c" label="Lives in">{person.city}</Row>,
            person.bio && <Row key="b" label="About">{person.bio}</Row>,
          ])}
        {named &&
          section('heritage', [
            person.gotra && <Row key="g" label="Gotra">{person.gotra}</Row>,
            person.kuldevta && <Row key="k" label="Kuldevta or kuldevi">{person.kuldevta}</Row>,
            person.nativeVillage && <Row key="v" label="Native village">{person.nativeVillage}</Row>,
            person.rashi && <Row key="r" label="Rashi">{person.rashi}</Row>,
            person.nakshatra && <Row key="n" label="Nakshatra">{person.nakshatra}</Row>,
          ])}
        {named &&
          section('birthday', [
            dayMonth && <Row key="b" label="Birthday">{dayMonth}</Row>,
            person.birthTime && <Row key="t" label="Time of birth">{person.birthTime}</Row>,
            person.birthPlace && <Row key="p" label="Place of birth">{person.birthPlace}</Row>,
          ])}
        {named &&
          section('personal', [
            birthYear && <Row key="y" label={isDeceased(person) ? 'Born' : 'Born in'}>{birthYear}{age !== null && (isDeceased(person) ? `, lived ${age} years` : `, ${age} years old`)}</Row>,
            person.bloodGroup && <Row key="b" label="Blood group">{person.bloodGroup}</Row>,
          ])}
        {named &&
          section('contact', [
            person.phone && <Row key="p" label="Phone"><a href={`tel:${person.phone.replace(/[^\d+]/g, '')}`}>{person.phone}</a></Row>,
            waDigits && <Row key="w" label="WhatsApp"><a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer">Send a message</a></Row>,
            person.email && <Row key="e" label="Email">{PLAIN_EMAIL.test(person.email) ? <a href={`mailto:${person.email}`}>{person.email}</a> : person.email}</Row>,
            person.instagram && <Row key="i" label="Instagram"><Social site="instagram" value={person.instagram} /></Row>,
            person.facebook && <Row key="f" label="Facebook"><Social site="facebook" value={person.facebook} /></Row>,
            person.linkedin && <Row key="l" label="LinkedIn"><Social site="linkedin" value={person.linkedin} /></Row>,
          ])}
        {!named && (
          <p className="locked">
            <Icon name="lock" size={15} />
            This person’s name and details are shared only within their own family.
          </p>
        )}

        <section className="section">
          <h3>Family</h3>
          {people('Parents', parents)}
          {people(partners.length > 1 ? 'Partners' : 'Partner', partners)}
          {people('Siblings', siblings)}
          {people('Children', children)}
          {!parents.length && !partners.length && !children.length && <p className="hint">No relatives added yet.</p>}
        </section>

        {mayInvite(data, graph, viewerId, person) && <InviteSection person={person} store={props.store} />}

        <FamilyShapes
          data={data}
          graph={graph}
          viewerId={viewerId}
          person={person}
          editable={editable}
          nameOf={nameOf}
          store={props.store}
          onChanged={props.onChanged}
        />

        {editable ? (
          <section className="section">
            <h3>Add a relative of {person.given || 'this person'}</h3>
            <div className="chips">
              <button type="button" className="chip is-add" disabled={parents.length >= 2} onClick={() => setMode('parent')}>
                <Icon name="plus" size={14} /> Parent
              </button>
              <button type="button" className="chip is-add" onClick={() => setMode('partner')}>
                <Icon name="plus" size={14} /> Partner
              </button>
              <button type="button" className="chip is-add" disabled={!parents.length} onClick={() => setMode('sibling')}>
                <Icon name="plus" size={14} /> Sibling
              </button>
              <button type="button" className="chip is-add" onClick={() => setMode('child')}>
                <Icon name="plus" size={14} /> Child
              </button>
            </div>
            {!parents.length && <p className="hint">Add a parent first, then siblings can be added.</p>}
          </section>
        ) : (
          <p className="hint">Only {person.given || 'this person'}, a child’s parents and the admins of their family can change this profile.</p>
        )}

        {mayRemove(data, graph, viewerId, person) && (
          <RemoveSection person={person} isMe={person.id === data.meId} store={props.store} onRemoved={props.onRemoved} />
        )}
      </div>
    </aside>
  );
}

/**
 * Makes an invitation and shows its code. The code is held here, in this one piece of
 * screen, and nowhere else: not in the address, not in storage, not in the tree. It is
 * drawn once, in one place, and is gone when the person presses Done or leaves the profile.
 */
function InviteSection({ person, store }: { person: Person; store: Store }) {
  const { busy, error, run } = useAction('invite');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const name = person.given || 'this person';

  const make = () =>
    run(async () => {
      setIssued(await createInvitation(store, person.id));
      setCopied('no');
    });
  const copy = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.code);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <section className="section" aria-label={`Invite ${name}`}>
      <h3>Invite {name}</h3>
      {issued ? (
        <div className="code-box" role="group" aria-label="Invitation code, shown once">
          <p className="code-label">Invitation code for {name}</p>
          <p className="code" data-testid="invitation-code">{issued.code}</p>
          <div className="item-actions">
            <button type="button" className="button is-primary" onClick={() => void copy()}>
              <Icon name="copy" size={16} /> Copy
            </button>
            <button type="button" className="button" onClick={() => setIssued(null)}>
              Done
            </button>
          </div>
          {copied === 'yes' && <p className="hint" role="status">Copied.</p>}
          {copied === 'failed' && <p className="hint" role="status">Your browser would not copy it. Select the code and copy it by hand.</p>}
          <p className="hint">
            This code is shown only now. Send it to {name}. It works once and lasts {INVITATION_DAYS} days, until {formatDay(issued.expiresAt)}. If it is lost, make a new one.
          </p>
        </div>
      ) : (
        <>
          <p className="hint">
            {name} has no account yet. Make an invitation and give them the code. It works once and lasts {INVITATION_DAYS} days. A new invitation ends any earlier one for {name}.
          </p>
          <button type="button" className="button" disabled={busy} onClick={() => void make()}>
            <Icon name="plus" size={16} /> {busy ? 'Making…' : 'Invite'}
          </button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** Removing someone, after a plain question that names them and says they can be brought back. */
function RemoveSection({ person, isMe, store, onRemoved }: { person: Person; isMe: boolean; store: Store; onRemoved(name: string): void }) {
  const { busy, error, run, clear } = useAction('remove');
  const [asking, setAsking] = useState(false);
  const name = person.given || 'this person';
  const words = removalWords(fullName(person) || name, isMe);

  if (!asking) {
    return (
      <button type="button" className="text-button is-danger" onClick={() => { clear(); setAsking(true); }}>
        {isMe ? 'Remove me from the tree' : `Remove ${name}`}
      </button>
    );
  }
  return (
    <div className="confirm" role="alertdialog" aria-label={words.title}>
      <h3>{words.title}</h3>
      <p>{words.body}</p>
      <div className="item-actions">
        <button
          type="button"
          className="button is-danger"
          disabled={busy}
          onClick={() => void run(async () => {
            await removePerson(store, person.id);
            onRemoved(fullName(person) || name);
          })}
        >
          {busy ? 'Removing…' : words.yes}
        </button>
        <button type="button" className="button" disabled={busy} onClick={() => setAsking(false)}>
          Keep {isMe ? 'me' : name}
        </button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

const KIND_LABEL: Record<RelativeKind, string> = { parent: 'parent', partner: 'partner', child: 'child', sibling: 'sibling' };

interface AddProps {
  kind: RelativeKind;
  person: Person;
  graph: Graph;
  /** A person's name as the viewer may see it. */
  nameOf(id: string): string;
  onCancel(): void;
  onAdd(draft: NewRelative): Promise<string | null>;
}

function AddRelative({ kind, person, graph, nameOf, onCancel, onAdd }: AddProps) {
  const partners = graph.partners.get(person.id) ?? [];
  const [given, setGiven] = useState('');
  const [surname, setSurname] = useState(kind === 'partner' ? '' : kind === 'parent' ? (person.maidenName ?? person.surname) : person.surname);
  const opposite = (g: Gender | undefined): Gender | '' => (g === 'm' ? 'f' : g === 'f' ? 'm' : '');
  const otherParent = graph.byId.get(person.parents[0] ?? '');
  const [gender, setGender] = useState<Gender | ''>(kind === 'partner' ? opposite(person.gender) : kind === 'parent' ? opposite(otherParent?.gender) : '');
  const [other, setOther] = useState(partners[partners.length - 1] ?? '');
  const [birthDate, setBirthDate] = useState('');
  const [birthOk, setBirthOk] = useState(true);
  const [deceased, setDeceased] = useState(false);
  const [married, setMarried] = useState(true);
  // Children of this person who have no other parent yet: a new partner is most likely theirs too.
  const lone = kind === 'partner' ? (graph.children.get(person.id) ?? []).filter((id) => (graph.parents.get(id) ?? []).length === 1) : [];
  const [alsoParentOf, setAlsoParentOf] = useState<string[]>(lone);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');

  return (
    <form
      className="panel-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (adding) return;
        if (!given.trim()) return setError('Add a first name to continue.');
        if (!gender) return setError('Choose a gender to continue. It decides the relation names.');
        if (!birthOk) return setError('Write the date of birth as DD-MM-YYYY, or leave it empty.');
        setAdding(true);
        setError('');
        // When it works, the panel moves on to the new relative and this form goes away.
        const refused = await onAdd({
          given,
          surname,
          gender,
          otherParentId: kind === 'child' && other ? other : undefined,
          birthDate: birthDate.trim() || undefined,
          deceased,
          married: kind === 'partner' ? married : undefined,
          parentOf: kind === 'partner' && lone.length ? alsoParentOf.filter((id) => lone.includes(id)) : undefined,
        });
        if (refused) {
          setError(refused);
          setAdding(false);
        }
      }}
    >
      <div className="panel-body">
        <button type="button" className="text-button" onClick={onCancel}>
          <Icon name="back" size={15} /> Back to {person.given || 'profile'}
        </button>
        <h3 className="form-title">
          Add a {KIND_LABEL[kind]} of {person.given || 'this person'}
        </h3>
        <label className="field">
          <span>First name</span>
          <input type="text" value={given} autoFocus onChange={(e) => setGiven(e.target.value)} />
        </label>
        <label className="field">
          <span>Surname</span>
          <input type="text" value={surname} onChange={(e) => setSurname(e.target.value)} />
        </label>
        <label className="field">
          <span>Gender</span>
          <select value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
            <option value="" disabled>
              Choose
            </option>
            <option value="m">Male</option>
            <option value="f">Female</option>
            <option value="o">Other</option>
          </select>
        </label>
        {kind === 'child' && partners.length > 0 && (
          <label className="field">
            <span>Other parent</span>
            <select value={other} onChange={(e) => setOther(e.target.value)}>
              {partners.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
              <option value="">Not in the tree</option>
            </select>
          </label>
        )}
        <DateField
          label="Date of birth, if you know it"
          value={birthDate}
          original=""
          onChange={(stored, valid) => {
            setBirthOk(valid);
            if (valid) setBirthDate(stored);
          }}
        />
        {kind === 'partner' && (
          <label className="check">
            <input type="checkbox" checked={married} onChange={(e) => setMarried(e.target.checked)} />
            <span>Married</span>
          </label>
        )}
        {lone.length > 0 && (
          <fieldset className="edit-group">
            <legend>Also the {gender === 'f' ? 'mother' : gender === 'm' ? 'father' : 'parent'} of</legend>
            {lone.map((id) => (
              <label key={id} className="check">
                <input
                  type="checkbox"
                  checked={alsoParentOf.includes(id)}
                  onChange={(e) => setAlsoParentOf((list) => (e.target.checked ? [...list, id] : list.filter((x) => x !== id)))}
                />
                <span>{nameOf(id)}</span>
              </label>
            ))}
            <p className="hint">Untick a child of an earlier marriage, or one born outside this one. A child who already has an account is asked first.</p>
          </fieldset>
        )}
        <label className="check">
          <input type="checkbox" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} />
          <span>Has passed away</span>
        </label>
        <p className="hint">Add what you know now. Afterwards the profile can be changed by the person themselves, a child’s parents and the admins of their family.</p>
      </div>
      <footer className="panel-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="button" disabled={adding} onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="button is-primary" disabled={adding}>
          {adding ? 'Adding…' : `Add ${KIND_LABEL[kind]}`}
        </button>
      </footer>
    </form>
  );
}
