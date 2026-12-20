# Open Tree

Open Tree is a family tree for Indian families. It remembers how everyone is related, names each relation the way the family does (मामा, बुआ, ताऊ, देवर), and lets every person decide who sees their details.

It is for families who want one shared tree that relatives can sign in to, add to and correct, without handing their details to a company. It is open source, and you can run your own copy.

**It is early.** It has been built and tried with a made-up family and a handful of testers, not yet with the public. The details of your relatives are only as safe as the access rules described in [The database and who may read it](docs/database.md): the server refuses everything and then opens exactly what each person allowed. Read that page before you put a real family in. To report a leak, see [SECURITY.md](SECURITY.md).

A relative signs in with their Google account, or with a link sent to their email, and the tree they see and edit is kept on a server, which sends each person only what the privacy levels allow. Two pages explain it in plain words: [Signing in and the tree on the server](docs/sign-in.md) and [The database and who may read it](docs/database.md).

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

## Hosting

The built app is plain files, so any static host will do. This is how to put it on Cloudflare Pages, connected to the GitHub repository.

In Cloudflare, go to Workers & Pages, Create, Pages, Connect to Git, and choose the repository. Then set:

| Setting | Value |
| --- | --- |
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Root directory | leave empty |
| Node version | 22. The file `.node-version` already says so; the environment variable `NODE_VERSION` set to `22` does the same |

No environment variable is needed. The app has addresses of its own (see [Addresses](#addresses)), so the host must answer an address that is not a file with `index.html`: for a Worker that is `"not_found_handling": "single-page-application"` under `assets` in `wrangler.jsonc`, and Pages does it by itself when there is no `404.html`. `public/_headers` makes Cloudflare send the headers that a page cannot set for itself (no other site may show the app in a frame). The address of the hosted project and its publishable key are in `src/lib/supabase.ts`, and both are meant to be public. To point a copy at a different project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Cloudflare before the build.

The app does not need to know its own address: it asks the browser, and the sign-in link brings the person back to where they asked from. The project, however, must be told once which addresses it may send people back to. When Cloudflare shows the address, `https://<project>.pages.dev`, open the Supabase dashboard, Authentication, URL Configuration, and set:

- **Site URL** to `https://<project>.pages.dev`
- **Redirect URLs** to add `https://<project>.pages.dev/**`. Keep the `http://localhost:5173/**` entry if you also run it on your own machine.

Supabase's built-in email service only sends a few emails an hour, and only to the project's own team. Before relatives outside the team can sign in, give the project its own email sending (Authentication, Emails, SMTP settings). See [For the project owner](docs/sign-in.md#for-the-project-owner).

Until the two settings above are made, the emailed link sends the person to the wrong address. If you later add your own domain, add it to both settings too. Cloudflare's preview deployments have other addresses and sign-in will not come back to them unless you add `https://*.<project>.pages.dev/**` as well.

## What it does

- **The tree.** Drag to move, pinch or scroll to zoom. Both families sit on one canvas, with the marriage that joins them drawn as a dotted line. A garland of marigolds marks relatives who have passed away.
- **Relation names.** Every person carries the name of their relation to you, in Devanagari or in English letters, followed by the English word (भतीजा / Nephew). "How are two people related?" lights the path between any two people and names the relation in both directions.
- **Indian details.** Gotra, kuldevta or kuldevi, native village, rashi, nakshatra, name at home, name in your own script, surname before marriage.
- **Signing in.** Continue with Google in one tap, or enter an email and open the link that arrives in the same browser. There is no password, and you stay signed in until you sign out in the menu. Google sign-in has to be switched on in the project first: see [Signing in](docs/sign-in.md).
- **Privacy.** Each group of details has its own audience: only me, close family, my family, or linked families. The server sends your browser only what you may see; the rest shows as a locked card or a note. "See the tree as" shows what another relative would see, out of the part of the tree that you can see.
- **Editing.** Add a parent, partner, sibling or child, add a photo, change any detail. A person edits their own profile, parents edit a child's, and family admins edit their family's. The server checks every change, and the app says so when it refuses one.
- **Light and dark.** The menu offers Light, Dark and Match the device. The app opens in Light and remembers the choice on the device.
- **Last change.** The home screen says what changed last and by whom, and keeps a thread of changes with filters. Each person is told only of changes to what they may read, and a change never carries the new value. A tree that existed before shows "No changes recorded yet" until its first new edit. [What is recorded](docs/database.md#the-changes-thread)
- **Invitations and requests.** A profile with no account is claimed with a code that works once and lasts 7 days. Close relatives who already have accounts are asked to agree, and a claim nobody finishes answering ends after 28 days. The menu lists requests to answer and requests sent, invitations, family admins and people removed, who can be brought back.
- **Your own tree.** An account that is in no tree yet can start one. "Save a copy to this device" downloads the part of the tree you can see as a JSON file.

## Addresses

The app has no router library: the browser's address bar and history are enough for five addresses (`src/lib/address.ts` reads and checks them, `src/lib/router.ts` moves between them).

| Address | What it is |
| --- | --- |
| `/` | The page before signing in. Today it is the sign-in screen, and the Growing tree landing goes in its place (`BeforeSignIn` in `src/App.tsx`), opening the sign-in as a dialog: `SignInScreen` renders as a page or, with `presentation="dialog"`, over the page behind it. Signed in, `/` goes on to `/home` |
| `/sign-in` | Signing in. `/sign-in?next=/tree/<id>` comes back to that page afterwards; any other `next` is ignored and the sign-in comes back to `/home` |
| `/home` | The home of groves. Signed out, it goes to `/sign-in` and comes back |
| `/tree/<id>` | One tree, by the id of its family, never by a name. An id the viewer cannot see, or that does not exist, shows the same plain "This tree is not available" |
| `/about`, `/privacy`, `/terms` | Plain files in `public/`, not part of the app |

Back, forward and reload work at every address. Where a sign-in comes back to is decided in one function, `returnAddress()` in `src/lib/redirect.ts`: this site's own address and the page wanted, built from the parts of that page, so it cannot point at another site.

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
| `src/lib/signin.ts` | The steps of signing in with Google or an emailed link |
| `src/lib/address.ts`, `src/lib/router.ts` | The addresses of the app, who may be at which, and moving between them with the browser's history |
| `src/lib/redirect.ts`, `src/lib/google.ts` | Where a sign-in comes back to, in one place, and the name and photo taken from Google |
| `src/lib/backend.ts`, `src/lib/supabase.ts` | What the app asks of a server, and the hosted project that answers |
| `src/lib/remote.ts` | Reading the tree from the server and saving changes through it |
| `src/lib/store.ts` | The saved-copy format, and the prototype's own editing, which the app no longer uses |
| `src/lib/theme.ts` | Which theme is on, and the colour each family gets |
| `src/lib/activity.ts` | "Last change" and the changes thread: reading what the server may tell this person, and the words for it. [What is recorded](docs/database.md#the-changes-thread) |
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

Relation names live in `src/data/kinshipTerms.ts` as a table keyed by the chain of steps from one person to the other, such as `F.B+` for father’s elder brother. Translating the table adds a language. Each entry is the Devanagari word, the roman word and a short English gloss; English mode shows the roman word with the gloss, such as “Tau (father’s elder brother)”, and Hindi mode shows Hindi only. One regional choice is used throughout (जीजा for any sister’s husband, भाभी for any brother’s wife); where no single word is used everywhere the entry is the plain Hindi chain, such as “दादी के भाई”. A relation with no entry is spelled out step by step.

## Where this is going

1. **One family.** Accounts, a server, and profiles that a relative claims by invitation. The database, its access rules, sign-in, the tree on the server and invitations are in place.
2. **Connect.** Linking families with the agreement of both sides, guest lists for invitations, reminders. The dates to remind are worked out in [Reminders](docs/reminders.md); nothing sends them yet.
3. **Memories.** Stories, voice recordings, GEDCOM import and export.
4. **Open up.** An encrypted vault for documents, more families, a guide to hosting your own copy.

## Limits for now

- The server knows a little more than the screens can show. [The list is here](docs/sign-in.md#what-the-screens-cannot-show-yet). [How marriages, partners and step-parents are drawn](docs/shapes.md).
- Relation names cover the common Hindi terms. Usage differs between regions and communities.

## Licence

[AGPL-3.0-or-later](LICENSE). You may use, change and host it. If you run a changed copy as a service for others, you must publish your changes.
