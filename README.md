# Open Tree

A family tree for Indian families. It remembers how everyone is related, names each relation the way the family does (मामा, बुआ, ताऊ, देवर), and lets every person decide who sees their details.

This is the Phase 0 prototype: it runs in the browser with no account and no server, and saves to the browser's own storage. It opens on a made-up family of 58 people, the Sharmas and the Mishras, joined by one marriage.

Phase 1 has begun underneath it: the database that will hold the tree on a server, with rules that let each relative read only what the privacy levels allow. The app does not use it yet. [The database and who may read it](docs/database.md) explains it in plain words.

## Run it

You need Node.js 20.19 or newer, or 22.12 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. To try it on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the network address.

```bash
npm test         # kinship, layout, privacy, editing, theme and reminder rules, and the database's access rules
npm run build    # type-check and build into dist/
```

## What it does

- **The tree.** Drag to move, pinch or scroll to zoom. Both families sit on one canvas, with the marriage that joins them drawn as a dotted line. A garland of marigolds marks relatives who have passed away.
- **Relation names.** Every person carries the name of their relation to you, in Devanagari or in English letters, followed by the English word (भतीजा / Nephew). "How are two people related?" lights the path between any two people and names the relation in both directions.
- **Indian details.** Gotra, kuldevta or kuldevi, native village, rashi, nakshatra, name at home, name in your own script, surname before marriage.
- **Privacy.** Each group of details has its own audience: only me, close family, my family, or linked families. "See the tree as" shows exactly what another relative would see.
- **Editing.** Add a parent, partner, sibling or child, add a photo, change any detail. A person edits their own profile, parents edit a child's, and family admins edit their family's.
- **Light and dark.** The menu offers Light, Dark and Match the device. The app opens in Light and remembers the choice on the device.
- **Your own tree.** "Start my own tree" clears the sample. "Save a copy to this device" downloads the tree as a JSON file that "Open a saved copy" reads back.

## How it is built

React, TypeScript and Vite. The only other things shipped to the browser are two open-source fonts, Mukta and Tiro Devanagari Hindi, bundled so the app works offline.

| Path | What is in it |
| --- | --- |
| `src/types.ts` | People, marriages, families and the links between families |
| `src/lib/graph.ts` | Parents, children, partners and siblings looked up from the data |
| `src/lib/kinship.ts` | Finds the path between two people and names it |
| `src/data/kinshipTerms.ts` | The Hindi relation names, one line each |
| `src/lib/layout.ts` | Places everyone on the canvas |
| `src/lib/privacy.ts` | Who may see and edit what |
| `src/lib/store.ts` | Saving, loading and editing the tree |
| `src/lib/theme.ts` | Which theme is on, and the colour each family gets |
| `src/lib/reminders.ts` | Birthdays, wedding anniversaries and death anniversaries inside a window of days. [What is reminded](docs/reminders.md) |
| `src/tokens.css` | Every colour, with its light and its dark value |
| `src/styles.css` | Layout and type. It names colours from `tokens.css` and holds none of its own |
| `src/data/sample.ts` | The sample family |
| `src/components/` | The canvas, the profile panel and the bars |
| `supabase/migrations/` | The database: its tables and the rules for who may read and change them |
| `src/db/` | Tests that run those rules in a database inside the test process and compare them with `src/lib/privacy.ts` |
| `scripts/check-hosted.mjs` | Asks the hosted database for everything without signing in, and expects nothing back |
| `docs/database.md` | The tables and how each privacy level is enforced |

### Changing a colour

Every colour is a named token in `src/tokens.css`. The first block is the light theme and the second gives each name its dark value, so a new colour needs a line in both. A family stores the name of its colour, `marigold` or `teal`, and the theme supplies the shade. The tests fail if a colour is written anywhere else.

### Adding a language

Relation names live in `src/data/kinshipTerms.ts` as a table keyed by the chain of steps from one person to the other, such as `F.B+` for father’s elder brother. Translating the table adds a language. A relation with no entry is spelled out step by step.

## Where this is going

1. **One family.** Accounts, a server, and profiles that a relative claims by invitation. The database and its access rules are in place; sign-in, loading the tree from the server and invitations are next.
2. **Connect.** Linking families with the agreement of both sides, guest lists for invitations, reminders. The dates to remind are worked out in [Reminders](docs/reminders.md); nothing sends them yet.
3. **Memories.** Stories, voice recordings, GEDCOM import and export.
4. **Open up.** An encrypted vault for documents, more families, a guide to hosting your own copy.

## Limits of the prototype

- Everything is stored in one browser. Nothing is shared between devices, and clearing the browser's data clears the tree. Save a copy first.
- Privacy is a preview. The whole tree is in the browser, so "See the tree as" shows what the rules would hide, but nothing is protected from someone with access to the device.
- Relation names cover the common Hindi terms. Usage differs between regions and communities.

## Licence

[AGPL-3.0-or-later](LICENSE). You may use, change and host it. If you run a changed copy as a service for others, you must publish your changes.
