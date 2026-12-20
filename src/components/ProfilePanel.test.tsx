import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import avatarCss from '../styles.css?raw';
import { sampleData } from '../data/sample';
import { LanguageProvider, t } from '../lib/i18n';
import { buildGraph } from '../lib/graph';
import { canEdit, canSee } from '../lib/privacy';
import type { Store } from '../lib/backend';
import type { Person } from '../types';
import { Avatar } from './Avatar';
import { ProfilePanel } from './ProfilePanel';

const data = sampleData();
const graph = buildGraph(data);

function editForm(viewerId: string, person: Person) {
  return renderToStaticMarkup(
    <LanguageProvider>
      <ProfilePanel
        data={data}
        graph={graph}
        viewerId={viewerId}
        person={person}
        kin={undefined}
        lang="en"
        startEditing
        onClose={() => undefined}
        onSelect={() => undefined}
        onSave={async () => []}
        onAdd={async () => null}
        onShowPath={() => undefined}
        onViewAs={() => undefined}
        store={{} as Store}
        onRemoved={() => undefined}
        onChanged={async () => undefined}
      />
    </LanguageProvider>,
  );
}

const checkbox = (html: string) => {
  const label = html.slice(html.indexOf('type="checkbox"') - 20, html.indexOf('type="checkbox"') + 400);
  return label.slice(0, label.indexOf('</label>'));
};

describe('recording that someone has passed away', () => {
  it('is open to whoever may edit the name, even without seeing age and blood group', () => {
    // Mahesh looks after the Sharmas but only sees Rohit as family, not as close family.
    const rohit = graph.byId.get('rohit')!;
    expect(canEdit(data, graph, 'mahesh', rohit)).toBe(true);
    expect(canSee(data, graph, 'mahesh', rohit, 'identity')).toBe(true);
    expect(canSee(data, graph, 'mahesh', rohit, 'personal')).toBe(false);
    expect(rohit.deceased).toBeFalsy();

    const html = editForm('mahesh', rohit);
    const box = checkbox(html);
    expect(box).toContain(t('en', 'passedAway'));
    expect(box).not.toContain('disabled');
    expect(html).not.toMatch(/can see .* age and blood group can record/);
  });

  it('shows the date of passing once the box is ticked', () => {
    const rohit = { ...graph.byId.get('rohit')!, deceased: true };
    expect(editForm('mahesh', rohit)).toContain(t('en', 'dateOfPassing'));
  });
});

describe('the photo of someone who has passed away', () => {
  const gone = { ...graph.byId.get('rohit')!, deceased: true };

  it('keeps its garland', () => {
    const html = renderToStaticMarkup(<Avatar person={gone} size={60} />);
    expect(html).toContain('avatar-passed');
    expect(html).toContain('class="garland"');
  });

  it('is never greyed or dimmed by the stylesheet', () => {
    const rules = [...avatarCss.matchAll(/([^{}]*avatar-passed[^{}]*)\{([^}]*)\}/g)];
    expect(rules.filter(([, , body]) => /filter|opacity|grayscale/.test(body))).toEqual([]);
    expect(avatarCss).not.toMatch(/\.avatar-passed\s+\.avatar-face/);
  });
});
