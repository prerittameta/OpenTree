import { useState, type ReactNode } from 'react';
import type { Store } from '../lib/backend';
import { createInvitation, defaultBlockTitle, formatDay, groupChoices, nameBlock, INVITATION_DAYS, mayInvite, mayRemove, removalWords, removePerson, type Issued } from '../lib/family';
import { inviteDestinations, inviteLetter, mailUrl, sendKind, whatsAppUrl } from '../lib/inviteSend';
import type { FieldGroup, Gender, Lang, Person, TreeData, Visibility } from '../types';
import { ageOf, birthdayOf, dayMonthOf, fullName, isDeceased, siblingsOf, yearOf, type Graph } from '../lib/graph';
import { fill, t, useLanguage, type CopyKey } from '../lib/i18n';
import { groupLabel } from '../lib/activity';
import { shortLabel, type Kinship } from '../lib/kinship';
import { LEVELS, canEdit, canSee, levelFor } from '../lib/privacy';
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
  label: CopyKey;
  hint?: CopyKey;
  long?: boolean;
}

const FIELDS: Record<FieldGroup, FieldSpec[]> = {
  identity: [
    { key: 'given', label: 'firstName' },
    { key: 'surname', label: 'surname' },
    { key: 'maidenName', label: 'maiden' },
    { key: 'nativeName', label: 'nativeScript' },
    { key: 'nickname', label: 'nameAtHome' },
  ],
  about: [
    { key: 'occupation', label: 'work' },
    { key: 'city', label: 'livesIn' },
    { key: 'bio', label: 'bioLines', long: true },
  ],
  heritage: [
    { key: 'gotra', label: 'gotra' },
    { key: 'kuldevta', label: 'kuldevta' },
    { key: 'nativeVillage', label: 'nativeVillage' },
    { key: 'rashi', label: 'rashi' },
    { key: 'nakshatra', label: 'nakshatra' },
  ],
  birthday: [
    { key: 'birthDate', label: 'dob' },
    { key: 'birthTime', label: 'birthTime', hint: 'birthTimeHint' },
    { key: 'birthPlace', label: 'birthPlace', hint: 'townHint' },
  ],
  personal: [{ key: 'bloodGroup', label: 'blood' }],
  contact: [
    { key: 'phone', label: 'phone' },
    { key: 'whatsapp', label: 'whatsapp' },
    { key: 'email', label: 'email' },
    { key: 'instagram', label: 'instagram', hint: 'userHint' },
    { key: 'facebook', label: 'facebook', hint: 'userOrLink' },
    { key: 'linkedin', label: 'linkedin', hint: 'userOrLink' },
  ],
};

const GROUPS: FieldGroup[] = ['identity', 'about', 'heritage', 'birthday', 'personal', 'contact'];

const HIDDEN_NOTE: Record<Visibility, CopyKey> = {
  me: 'hideMe',
  close: 'hideClose',
  family: 'hideFamily',
  linked: 'hideLinked',
};
const LEVEL_KEY: Record<Visibility, CopyKey> = {
  me: 'onlyMe',
  close: 'closeFamily',
  family: 'myFamily',
  linked: 'linkedFamilies',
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
    return canSee(data, graph, viewerId, p, 'identity') ? p.given || t(lang, 'unnamed') : t(lang, 'privateShort');
  };

  const parents = graph.parents.get(person.id) ?? [];
  const partners = graph.partners.get(person.id) ?? [];
  const children = graph.children.get(person.id) ?? [];
  const siblings = siblingsOf(graph, person.id);

  const header = (
    <header className="panel-head">
      <button type="button" className="icon-button panel-close" onClick={onClose} aria-label={t(lang, 'closeProfile')}>
        <Icon name="close" />
      </button>
      <Avatar person={mode === 'edit' ? draft : person} size={92} colors={colors} hidden={!named} />
      <div className="panel-title">
        <h2>{named ? fullName(person) : t(lang, 'privateProfile')}</h2>
        {named && person.nativeName && <p className="panel-native">{person.nativeName}</p>}
        {!!props.waitingNames?.length && <HoldNote names={props.waitingNames} />}
        {isSelf ? (
          <p className="panel-kin">{viewerId === data.meId ? t(lang, 'you') : fill(lang, 'seeAs', { name: person.given })}</p>
        ) : kin ? (
          <p className={`panel-kin${kin.named ? '' : ' is-spelled'}`}>
            {kin.named ? <span className="kin-hindi">{shortLabel(kin, lang)}</span> : lang === 'hi' && <span className="kin-hindi">{kin.hi}</span>}
          </p>
        ) : (
          <p className="panel-kin">{lang === 'hi' ? `${viewer?.given ?? t(lang, 'you')} से अभी जुड़े नहीं` : `Not connected to ${viewer?.given ?? 'you'} yet`}</p>
        )}
        {!isSelf && kin && (
          <p className="panel-chain">
            {lang === 'hi' ? `${viewer?.given ?? ''} की ${kin.descHi}` : `${viewer?.given}’s ${kin.descEn}`}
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
    return (
      <aside className="panel" aria-label={`Edit ${fullName(person)}`}>
        {header}
        <div className="panel-body">
          <label className="photo-pick">
            <Icon name="camera" />
            {draft.photo ? t(lang, 'changePhoto') : t(lang, 'addPhoto')}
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
              {fill(lang, 'cannotChange', { group: groupLabel(group, lang), name: person.given || t(lang, 'thisPerson'), note: t(lang, HIDDEN_NOTE[levelFor(person, group)]) })}
            </p>
          ) : group === 'birthday' && !sees('personal') ? (
            <p key={group} className="locked">
              <Icon name="lock" size={15} />
              {fill(lang, 'birthdayLocked', { group: groupLabel(group, lang), name: person.given || t(lang, 'thisPerson') })}
            </p>
          ) : (
            <fieldset key={group} className="edit-group">
              <legend>{groupLabel(group, lang)}</legend>
              <label className="who">
                <Icon name="eye" size={15} />
                <span>{t(lang, 'whoCanSee')}</span>
                <select value={levelFor(draft, group)} onChange={(e) => setLevel(group, e.target.value as Visibility)}>
                  {LEVELS.filter((l) => group !== 'identity' || l === 'family' || l === 'linked').map((l) => (
                    <option key={l} value={l}>
                      {t(lang, LEVEL_KEY[l])}
                    </option>
                  ))}
                </select>
              </label>
              {group === 'personal' && <p className="hint">{t(lang, 'birthFollows')}</p>}

              {FIELDS[group].map((f) =>
                f.key === 'birthDate' ? (
                  <DateField
                    key={f.key}
                    label={t(lang, f.label)}
                    value={draft.birthDate ?? ''}
                    original={person.birthDate ?? ''}
                    onChange={(stored, valid) => {
                      setDatesOk((ok) => ({ ...ok, birth: valid }));
                      if (valid) set('birthDate', stored);
                    }}
                  />
                ) : (
                  <label key={f.key} className="field">
                    <span>{t(lang, f.label)}</span>
                    {f.long ? (
                      <textarea rows={3} value={draft[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)} />
                    ) : (
                      <input type="text" value={draft[f.key] ?? ''} placeholder={f.hint ? t(lang, f.hint) : undefined} onChange={(e) => set(f.key, e.target.value)} />
                    )}
                  </label>
                ),
              )}

              {group === 'identity' && (
                <>
                  <label className="field">
                    <span>{t(lang, 'gender')}</span>
                    <select value={draft.gender} onChange={(e) => setDraft((d) => ({ ...d, gender: e.target.value as Gender }))}>
                      <option value="m">{t(lang, 'male')}</option>
                      <option value="f">{t(lang, 'female')}</option>
                      <option value="o">{t(lang, 'other')}</option>
                    </select>
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={isDeceased(draft)} onChange={(e) => setDraft((d) => ({ ...d, deceased: e.target.checked, deathDate: e.target.checked ? d.deathDate : undefined }))} />
                    <span>{t(lang, 'passedAway')}</span>
                  </label>
                  {isDeceased(draft) && (
                    <DateField
                      label={t(lang, 'dateOfPassing')}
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
            {partly ? t(lang, 'done') : t(lang, 'cancel')}
          </button>
          <button type="button" className="button is-primary" disabled={saving} onClick={save}>
            {saving ? t(lang, 'saving') : t(lang, 'saveChanges')}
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
          <h3>{groupLabel(group, lang)}</h3>
          <p className="locked">
            <Icon name="lock" size={15} />
            {person.given || t(lang, 'thisPerson')} {t(lang, HIDDEN_NOTE[level])}.
          </p>
        </section>
      );
    }
    if (!shown.length) return null;
    return (
      <section key={group} className="section">
        <h3>
          {groupLabel(group, lang)}
          {editable && <span className="level">{t(lang, LEVEL_KEY[level])}</span>}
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
    <aside className="panel" aria-label={named ? fullName(person) : t(lang, 'privateProfile')}>
      {header}
      <div className="panel-body">
        <div className="actions">
          {!isSelf && kin && (
            <button type="button" className="button is-primary" onClick={props.onShowPath}>
              <Icon name="relation" /> {t(lang, 'showRelated')}
            </button>
          )}
          {!isSelf && named && (
            <button type="button" className="button" onClick={props.onViewAs}>
              <Icon name="eye" /> {fill(lang, 'seeAs', { name: person.given })}
            </button>
          )}
          {editable && (
            <button type="button" className="button" onClick={() => { setDraft(person); setDatesOk({ birth: true, death: true }); setError([]); setMode('edit'); }}>
              <Icon name="edit" /> {t(lang, 'edit')}
            </button>
          )}
        </div>

        {named &&
          section('identity', [
            person.nickname && <Row key="n" label={t(lang, 'nameAtHome')}>{person.nickname}</Row>,
            person.maidenName && <Row key="m" label={t(lang, 'beforeMarriage')}>{person.maidenName}</Row>,
            isDeceased(person) && <Row key="d" label={t(lang, 'passedLabel')}>{person.deathDate ? (dayMonthOf(person.deathDate) ? `${dayMonthOf(person.deathDate)} ${yearOf(person.deathDate)}` : yearOf(person.deathDate)) : t(lang, 'dateNotRecorded')}</Row>,
          ])}
        {named &&
          section('about', [
            person.occupation && <Row key="o" label={t(lang, 'work')}>{person.occupation}</Row>,
            person.city && <Row key="c" label={t(lang, 'livesIn')}>{person.city}</Row>,
            person.bio && <Row key="b" label={t(lang, 'aboutThem')}>{person.bio}</Row>,
          ])}
        {named &&
          section('heritage', [
            person.gotra && <Row key="g" label={t(lang, 'gotra')}>{person.gotra}</Row>,
            person.kuldevta && <Row key="k" label={t(lang, 'kuldevta')}>{person.kuldevta}</Row>,
            person.nativeVillage && <Row key="v" label={t(lang, 'nativeVillage')}>{person.nativeVillage}</Row>,
            person.rashi && <Row key="r" label={t(lang, 'rashi')}>{person.rashi}</Row>,
            person.nakshatra && <Row key="n" label={t(lang, 'nakshatra')}>{person.nakshatra}</Row>,
          ])}
        {named &&
          section('birthday', [
            dayMonth && <Row key="b" label={t(lang, 'birthday')}>{dayMonth}</Row>,
            person.birthTime && <Row key="t" label={t(lang, 'birthTime')}>{person.birthTime}</Row>,
            person.birthPlace && <Row key="p" label={t(lang, 'birthPlace')}>{person.birthPlace}</Row>,
          ])}
        {named &&
          section('personal', [
            birthYear && <Row key="y" label={t(lang, isDeceased(person) ? 'born' : 'bornIn')}>{birthYear}{age !== null && fill(lang, isDeceased(person) ? 'livedYears' : 'yearsOld', { age: String(age) })}</Row>,
            person.bloodGroup && <Row key="b" label={t(lang, 'blood')}>{person.bloodGroup}</Row>,
          ])}
        {named &&
          section('contact', [
            person.phone && <Row key="p" label={t(lang, 'phone')}><a href={`tel:${person.phone.replace(/[^\d+]/g, '')}`}>{person.phone}</a></Row>,
            waDigits && <Row key="w" label={t(lang, 'whatsapp')}><a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer">{t(lang, 'sendMessage')}</a></Row>,
            person.email && <Row key="e" label={t(lang, 'email')}>{PLAIN_EMAIL.test(person.email) ? <a href={`mailto:${person.email}`}>{person.email}</a> : person.email}</Row>,
            person.instagram && <Row key="i" label={t(lang, 'instagram')}><Social site="instagram" value={person.instagram} /></Row>,
            person.facebook && <Row key="f" label={t(lang, 'facebook')}><Social site="facebook" value={person.facebook} /></Row>,
            person.linkedin && <Row key="l" label={t(lang, 'linkedin')}><Social site="linkedin" value={person.linkedin} /></Row>,
          ])}
        {!named && (
          <p className="locked">
            <Icon name="lock" size={15} />
            This person’s name and details are shared only within their own family.
          </p>
        )}

        <section className="section">
          <h3>{t(lang, 'family')}</h3>
          {people(t(lang, 'parents'), parents)}
          {people(t(lang, partners.length > 1 ? 'partners' : 'partner'), partners)}
          {people(t(lang, 'siblings'), siblings)}
          {people(t(lang, 'children'), children)}
          {!parents.length && !partners.length && !children.length && <p className="hint">{t(lang, 'noRelatives')}</p>}
        </section>

        <GroupSection data={data} graph={graph} viewerId={viewerId} person={person} store={props.store} onChanged={props.onChanged} />

        {mayInvite(data, graph, viewerId, person) && (
          <InviteSection
            person={person}
            store={props.store}
            canReadContact={sees('contact')}
            who={person.given || t(lang, 'thisPerson')}
            inviter={viewer ? fullName(viewer) : t(lang, 'you')}
            family={familyCalled(data, person)}
          />
        )}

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
            <h3>{fill(lang, 'addRelativeOf', { name: person.given || t(lang, 'thisPerson') })}</h3>
            <div className="chips">
              <button type="button" className="chip is-add" disabled={parents.length >= 2} onClick={() => setMode('parent')}>
                <Icon name="plus" size={14} /> {t(lang, 'addParent')}
              </button>
              <button type="button" className="chip is-add" onClick={() => setMode('partner')}>
                <Icon name="plus" size={14} /> {t(lang, 'partner')}
              </button>
              <button type="button" className="chip is-add" disabled={!parents.length} onClick={() => setMode('sibling')}>
                <Icon name="plus" size={14} /> {t(lang, 'addSibling')}
              </button>
              <button type="button" className="chip is-add" onClick={() => setMode('child')}>
                <Icon name="plus" size={14} /> {t(lang, 'addChild')}
              </button>
            </div>
            {!parents.length && <p className="hint">{t(lang, 'addParentFirst')}</p>}
          </section>
        ) : (
          <p className="hint">{fill(lang, 'onlyEditors', { name: person.given || t(lang, 'thisPerson') })}</p>
        )}

        {mayRemove(data, graph, viewerId, person) && (
          <RemoveSection person={person} isMe={person.id === data.meId} store={props.store} onRemoved={props.onRemoved} />
        )}
      </div>
    </aside>
  );
}

/**
 * Makes an invitation and shows its code. The code stays on this screen until Done or
 * until the profile is left: it is not saved in storage or in the tree. Sending it
 * puts the code only in the WhatsApp or email message opened on this device.
 */
/** The family this invitation is for: one the inviter looks after, or the person's own. */
function familyCalled(data: TreeData, person: Person): string {
  const theirs = data.families.filter((f) => person.families.includes(f.id));
  return (theirs.find((f) => f.admins.includes(data.meId)) ?? theirs[0])?.name ?? '';
}

function InviteSection({
  person,
  store,
  canReadContact,
  who,
  inviter,
  family,
}: {
  person: Person;
  store: Store;
  /** Contact the server already allowed this inviter to read. A hidden number is not used. */
  canReadContact: boolean;
  who: string;
  inviter: string;
  family: string;
}) {
  const { lang } = useLanguage();
  const { busy, error, run } = useAction('invite');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  /** Typed once to open WhatsApp or mail. Never written to the tree or to storage. */
  const [typed, setTyped] = useState('');
  const name = person.given || t(lang, 'thisPerson');

  const make = () =>
    run(async () => {
      setIssued(await createInvitation(store, person.id));
      setCopied('no');
      setTyped('');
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

  const letter = issued
    ? inviteLetter(lang, { who, inviter, family, code: issued.code, date: formatDay(issued.expiresAt) })
    : null;
  const known = inviteDestinations(canReadContact, person);
  const typedKind = sendKind(typed);
  const typedHref = letter && typedKind === 'email'
    ? mailUrl(typed, letter.subject, letter.body)
    : letter && typedKind === 'whatsapp'
      ? whatsAppUrl(typed, letter.body)
      : '';

  return (
    <section className="section" aria-label={fill(lang, 'inviteTitle', { name })}>
      <h3>{fill(lang, 'inviteTitle', { name })}</h3>
      {issued && letter ? (
        <div className="code-box" role="group" aria-label={t(lang, 'codeOnce')}>
          <p className="code-label">{fill(lang, 'inviteCode', { name })}</p>
          <p className="code" data-testid="invitation-code">{issued.code}</p>
          <div className="item-actions">
            <button type="button" className="button is-primary" onClick={() => void copy()}>
              <Icon name="copy" size={16} /> {t(lang, 'copyCode')}
            </button>
            <button type="button" className="button" onClick={() => setIssued(null)}>
              {t(lang, 'done')}
            </button>
          </div>
          {copied === 'yes' && <p className="hint" role="status">{t(lang, 'copied')}</p>}
          {copied === 'failed' && <p className="hint" role="status">{t(lang, 'copyFailed')}</p>}
          <p className="hint">{fill(lang, 'codeShownOnce', { name, days: String(INVITATION_DAYS), until: formatDay(issued.expiresAt) })}</p>
          {(known.whatsapp || known.email) ? (
            <div className="item-actions">
              {known.whatsapp && (
                <a className="button" href={whatsAppUrl(known.whatsapp, letter.body)} target="_blank" rel="noreferrer">
                  {t(lang, 'sendWhatsApp')}
                </a>
              )}
              {known.email && (
                <a className="button" href={mailUrl(known.email, letter.subject, letter.body)}>
                  {t(lang, 'sendEmail')}
                </a>
              )}
            </div>
          ) : (
            <label className="field">
              <span>{t(lang, 'sendTyped')}</span>
              <input
                type="text"
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <p className="hint">{t(lang, 'sendTypedHint')}</p>
              {typedHref ? (
                <a className="button" href={typedHref} target={typedKind === 'whatsapp' ? '_blank' : undefined} rel="noreferrer" onClick={() => setTyped('')}>
                  {t(lang, 'sendNow')}
                </a>
              ) : (
                <button type="button" className="button" disabled>{t(lang, 'sendNow')}</button>
              )}
            </label>
          )}
        </div>
      ) : (
        <>
          <p className="hint">{fill(lang, 'inviteNoAccount', { name, days: String(INVITATION_DAYS) })}</p>
          <button type="button" className="button" disabled={busy} onClick={() => void make()}>
            <Icon name="plus" size={16} /> {busy ? t(lang, 'making') : t(lang, 'inviteButton')}
          </button>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

/** Removing someone, after a plain question that names them and says they can be brought back. */
/** "Group as a family": makes a named block of a couple, the same for everyone in the family. For an admin of the family. */
function GroupSection({
  data,
  graph,
  viewerId,
  person,
  store,
  onChanged,
}: {
  data: TreeData;
  graph: Graph;
  viewerId: string;
  person: Person;
  store: Store;
  onChanged(): Promise<void>;
}) {
  const { lang } = useLanguage();
  const { busy, error, run } = useAction('block');
  const choices = groupChoices(data, graph, viewerId, person);
  if (!choices.length) return null;
  return (
    <section className="section" aria-label={t(lang, 'groupAsFamily')}>
      <div className="chips">
        {choices.map(({ partner, familyId }) => (
          <button
            key={partner.id}
            type="button"
            className="chip is-add"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await nameBlock(store, familyId, person.id, partner.id, defaultBlockTitle(person, partner, lang));
                await onChanged();
              })
            }
          >
            <Icon name="plus" size={14} />{' '}
            {choices.length > 1 ? fill(lang, 'groupAsFamilyWith', { name: partner.given || t(lang, 'thisPerson') }) : t(lang, 'groupAsFamily')}
          </button>
        ))}
      </div>
      <p className="hint">{t(lang, 'groupAsFamilyNote')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function RemoveSection({ person, isMe, store, onRemoved }: { person: Person; isMe: boolean; store: Store; onRemoved(name: string): void }) {
  const { lang } = useLanguage();
  const { busy, error, run, clear } = useAction('remove');
  const [asking, setAsking] = useState(false);
  const name = person.given || 'this person';
  const words = removalWords(fullName(person) || name, isMe, lang);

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
  const { lang } = useLanguage();
  const kindWord = t(lang, kind === 'parent' ? 'kindParent' : kind === 'partner' ? 'kindPartner' : kind === 'child' ? 'kindChild' : 'kindSibling');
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
        if (!given.trim()) return setError(t(lang, 'needFirst'));
        if (!gender) return setError(t(lang, 'needGender'));
        if (!birthOk) return setError(t(lang, 'badDate'));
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
          <Icon name="back" size={15} /> {fill(lang, 'backTo', { name: person.given || t(lang, 'profileWord') })}
        </button>
        <h3 className="form-title">
          {fill(lang, 'addKindOf', { kind: kindWord, name: person.given || t(lang, 'thisPerson') })}
        </h3>
        <label className="field">
          <span>{t(lang, 'firstName')}</span>
          <input type="text" value={given} autoFocus onChange={(e) => setGiven(e.target.value)} />
        </label>
        <label className="field">
          <span>{t(lang, 'surname')}</span>
          <input type="text" value={surname} onChange={(e) => setSurname(e.target.value)} />
        </label>
        <label className="field">
          <span>{t(lang, 'gender')}</span>
          <select value={gender} onChange={(e) => setGender(e.target.value as Gender | '')}>
            <option value="" disabled>
              {t(lang, 'choose')}
            </option>
            <option value="m">{t(lang, 'male')}</option>
            <option value="f">{t(lang, 'female')}</option>
            <option value="o">{t(lang, 'other')}</option>
          </select>
        </label>
        {kind === 'child' && partners.length > 0 && (
          <label className="field">
            <span>{t(lang, 'otherParent')}</span>
            <select value={other} onChange={(e) => setOther(e.target.value)}>
              {partners.map((id) => (
                <option key={id} value={id}>
                  {nameOf(id)}
                </option>
              ))}
              <option value="">{t(lang, 'notInTree')}</option>
            </select>
          </label>
        )}
        <DateField
          label={t(lang, 'dobIfKnown')}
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
            <span>{t(lang, 'married')}</span>
          </label>
        )}
        {lone.length > 0 && (
          <fieldset className="edit-group">
            <legend>{fill(lang, 'alsoThe', { role: t(lang, gender === 'f' ? 'roleMother' : gender === 'm' ? 'roleFather' : 'roleParent') })}</legend>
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
            <p className="hint">{t(lang, 'untickChild')}</p>
          </fieldset>
        )}
        <label className="check">
          <input type="checkbox" checked={deceased} onChange={(e) => setDeceased(e.target.checked)} />
          <span>{t(lang, 'passedAway')}</span>
        </label>
        <p className="hint">{t(lang, 'addWhatYouKnow')}</p>
      </div>
      <footer className="panel-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" className="button" disabled={adding} onClick={onCancel}>
          {t(lang, 'cancel')}
        </button>
        <button type="submit" className="button is-primary" disabled={adding}>
          {adding ? t(lang, 'adding') : fill(lang, 'addKind', { kind: kindWord })}
        </button>
      </footer>
    </form>
  );
}
