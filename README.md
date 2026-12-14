# Open Tree

A family tree for Indian families. It remembers how everyone is related, names each relation the way the family does (मामा, बुआ, ताऊ, देवर), and lets every person decide who sees their details.

Phase 1 is under way. A relative signs in with a link sent to their email, and the tree they see and edit is kept on a server, which sends each person only what the privacy levels allow. Two pages explain it in plain words: [Signing in and the tree on the server](docs/sign-in.md) and [The database and who may read it](docs/database.md).

The made-up family of the prototype, the Sharmas and the Mishras, 58 people joined by one marriage, can be loaded into a project to try it.

## Run it

You need Node.js 20.19 or newer, or 22.12 or newer.

```bash
npm install
npm run dev
```

Open the address it prints. It shows the sign-in screen of the hosted project. To try it on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the network address.

To try the app without a hosted project or an email, add `?practice` to the address, as in `http://localhost:5173/?practice`. The dev server then keeps a practice tree of its own, with the same access rules, and the "check your email" screen offers to open the link for you. Sign in as `arjun@example.com`, or as anyone else in the practice tree by their first name, such as `rohit@example.com`. Any other address is an account that is nobody in a tree yet.

```bash
npm test         # kinship, layout, privacy, theme and reminder rules, the database's access rules, signing in, and loading and saving through the database
npm run build    # type-check and build into dist/
```

Neither needs a network or a secret.

## What it does

- **The tree.** Drag to move, pinch or scroll to zoom. Both families sit on one canvas, with the marriage that joins them drawn as a dotted line. A garland of marigolds marks relatives who have passed away.
- **Relation names.** Every person carries the name of their relation to you, in Devanagari or in English letters, followed by the English word (भतीजा / Nephew). "How are two people related?" lights the path between any two people and names the relation in both directions.
- **Indian details.** Gotra, kuldevta or kuldevi, native village, rashi, nakshatra, name at home, name in your own script, surname before marriage.
- **Signing in.** Enter an email, open the link that arrives in the same browser, and you are signed in. There is no password. Signing out is in the menu.
- **Privacy.** Each group of details has its own audience: only me, close family, my family, or linked families. The server sends your browser only what you may see; the rest shows as a locked card or a note. "See the tree as" shows what another relative would see, out of the part of the tree that you can see.
- **Editing.** Add a parent, partner, sibling or child, add a photo, change any detail. A person edits their own profile, parents edit a child's, and family admins edit their family's. The server checks every change, and the app says so when it refuses one.
- **Light and dark.** The menu offers Light, Dark and Match the device. The app opens in Light and remembers the choice on the device.
- **Invitations and requests.** A profile with no account is claimed with a code that works once and lasts 7 days. Close relatives who already have accounts are asked to agree, and a claim nobody finishes answering ends after 28 days. The menu lists requests to answer and requests sent, invitations, family admins and people removed, who can be brought back.
- **Your own tree.** An account that is in no tree yet can start one. "Save a copy to this device" downloads the part of the tree you can see as a JSON file.

## How it is built

React, TypeScript and Vite. The only other things shipped to the browser are the Supabase client library, which signs in and talks to the server, and two open-source fonts, Mukta and Tiro Devanagari Hindi.

| Path | What is in it |
| --- | --- |
| `src/types.ts` | People, marriages, families and the links between families |
| `src/lib/graph.ts` | Parents, children, partners and siblings looked up from the data |
| `src/lib/kinship.ts` | Finds the path between two people and names it |
| `src/data/kinshipTerms.ts` | The Hindi relation names, one line each |
| `src/lib/layout.ts` | Places everyone on the canvas |
| `src/lib/privacy.ts` | Who may see and edit what |
| `src/lib/signin.ts` | The steps of signing in with an emailed link |
| `src/lib/backend.ts`, `src/lib/supabase.ts` | What the app asks of a server, and the hosted project that answers |
| `src/lib/remote.ts` | Reading the tree from the server and saving changes through it |
| `src/lib/store.ts` | The saved-copy format, and the prototype's own editing, which the app no longer uses |
| `src/lib/theme.ts` | Which theme is on, and the colour each family gets |
| `src/lib/reminders.ts` | Birthdays, wedding anniversaries and death anniversaries inside a window of days. [What is reminded](docs/reminders.md) |
| `src/tokens.css` | Every colour, with its light and its dark value |
| `src/styles.css` | Layout and type. It names colours from `tokens.css` and holds none of its own |
| `src/data/sample.ts` | The sample family |
| `src/components/` | The sign-in screens, the canvas, the profile panel and the bars |
| `src/dev/` | The practice mode of the dev server and the sample family as a seed. Not part of the built app |
| `scripts/seed.mjs`, `scripts/attach.mjs` | For the project owner: load the sample family, and link an account to a sample person |
| `scripts/two-accounts.mjs` | For the project owner: shows two signed-in accounts getting different things for the same person |
| `docs/sign-in.md` | Signing in, what the browser keeps, and what the screens cannot show yet |
| `supabase/migrations/` | The database: its tables and the rules for who may read and change them |
| `src/db/` | Tests that run those rules in a database inside the test process and compare them with `src/lib/privacy.ts` |
| `scripts/check-hosted.mjs` | Asks the hosted database for everything without signing in, and expects nothing back |
| `docs/database.md` | The tables and how each privacy level is enforced |

### Changing a colour

Every colour is a named token in `src/tokens.css`. The first block is the light theme and the second gives each name its dark value, so a new colour needs a line in both. A family stores the name of its colour, `marigold` or `teal`, and the theme supplies the shade. The tests fail if a colour is written anywhere else.

### Adding a language

Relation names live in `src/data/kinshipTerms.ts` as a table keyed by the chain of steps from one person to the other, such as `F.B+` for father’s elder brother. Translating the table adds a language. A relation with no entry is spelled out step by step.

## Where this is going

1. **One family.** Accounts, a server, and profiles that a relative claims by invitation. The database, its access rules, sign-in, the tree on the server and invitations are in place.
2. **Connect.** Linking families with the agreement of both sides, guest lists for invitations, reminders. The dates to remind are worked out in [Reminders](docs/reminders.md); nothing sends them yet.
3. **Memories.** Stories, voice recordings, GEDCOM import and export.
4. **Open up.** An encrypted vault for documents, more families, a guide to hosting your own copy.

## Limits for now

- A relative cannot yet join a tree that someone else started. Until invitations exist, only the project owner can link an account to a profile.
- The server knows more than the screens can show: several marriages in order, marriages that ended, partners who never married, step-parents. [The list is here](docs/sign-in.md#what-the-screens-cannot-show-yet).
- Nobody can be removed from a tree yet.
- Relation names cover the common Hindi terms. Usage differs between regions and communities.

## Licence

[AGPL-3.0-or-later](LICENSE). You may use, change and host it. If you run a changed copy as a service for others, you must publish your changes.
