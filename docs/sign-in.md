# Signing in and the tree on the server

The prototype kept the whole tree in one browser. Now a relative signs in, and the tree they see and edit is the one the server holds, under the rules in [The database and who may read it](database.md). This page explains what the app does with that, in plain words.

## Signing in

1. Signed out, the app shows one screen: enter your email.
2. The server emails a link. The app says "Check your email".
3. Opening the link, in the same browser that asked for it, signs in and shows the tree.

There is no password. The link works once, for one hour, and only in the browser that asked for it. Opened anywhere else, it does nothing, and the app says to ask for a new one there. Signing out is in the "..." menu and signs out this device only.

What the app does to be gentle with a small email allowance:

- It never asks for a link by itself. One press, one email.
- After sending, "Send it again" waits one minute.
- A reload while you wait comes back to "Check your email" instead of the form, for as long as the link lasts.
- When the server says too many emails have gone out, the app says so and sends nothing more.

An account that is nobody in a tree yet sees nothing of anyone's tree. It is offered to start a tree of its own. Joining a tree someone else started needs invitations, which are not built yet.

## What the browser keeps

- **The session.** The Supabase client keeps it in the browser's local storage, so that a reload stays signed in, and renews it in the background. Signing out removes it from the browser and takes the tree off the screen, also when the server cannot be reached to be told. Anyone who can use the unlocked device while it is signed in can open the tree, as with any site that stays signed in. A session that was copied off the device before signing out goes on working until it runs out, within the hour.
- **A one-time key for the link**, from asking for a link until it is opened. It is what ties the link to this browser.
- **That a link was sent**, and to which address, for the tab, so a reload does not ask for another email.
- **The theme, the script for relation names, and whether the first tip was dismissed**, as before.
- **Not the tree.** It is fetched each time the app opens and after every change, and held in memory only.
- **A tree from the prototype**, if this browser was used with it before sign-in existed. The app no longer reads it. While it is there, the menu offers to save it as a file and to remove it.

The built app carries rules for the browser (a content security policy): it runs only its own scripts, shows only its own pictures and pictures stored whole in the tree, and talks only to the project. A photo that is an address on another site is not shown, since fetching it would tell that site who opened the tree.

The link in the email carries a one-time code, never the session, and the code is only good together with the key kept in the browser that asked. So a link cannot be used to sign someone in to another person's account, a link that is forwarded or read by someone else opens nothing, and no session is ever in an address or in the browser's history. The app clears the code from the address once it is used.

An address that does carry a session after the `#`, as links from before this did, is never accepted. The first thing the app does when it opens is take whatever a sign-in left out of the address bar, unread, and ask for a new link. Nobody is signed in by such an address, and one opened while signed in changes nothing.

The cost is that the link must be opened in the same browser. An email app that opens links in a browser of its own, which is common on phones, will not sign in. The usual answer is to also put a six-digit code in the email, to be typed into the app. That needs the email's wording changed in the project's dashboard and a field in the app, and is not built yet.

## What you see, and what is withheld

The server decides what each account may read, and sends nothing else. The app does not work it out again; it shows what arrived:

- A person whose name did not arrive is a **locked card**: "Private", with their place in the tree and the relation name, which the server allows.
- A group of details that did not arrive shows as a **note** saying how widely that person shares it.
- A tree can have **parts you cannot see**: a child with one visible parent, a couple with one visible partner. The canvas draws what is there.
- **Relation names** such as ताऊ and चाचा need to know which sibling is the elder. Most dates of birth are not shared with you, so the server sends the order of siblings instead, and the app uses it.
- **"See the tree as"** works on the part of the tree you can see: it shows what another relative would see of it, worked out in the browser with the same rules as before. It can never show more than you were sent.

## Changing things

Every change goes to the server, which checks it and may refuse:

- **Details** are saved one group at a time, as the rules are per group. When some groups are saved and some refused, the app lists what was not saved and keeps the form open.
- **Who can see this** is set through the database's `set_visibility`. Only the person themselves can choose it once they have an account.
- **A relative** is added through `add_relative`. The first name, surname, gender, date of birth and whether the person has passed away are given when adding, because afterwards only the person themselves, a child's parents and the family's admins can change the profile. The server refuses a relative that would give a close relative to someone else who has an account; the app says so.
- After each change the app reads the tree again, so the screen always shows what the server holds.

## The menu

- **Save a copy to this device** still downloads a file. It now holds the part of the tree your account can see, in the same format as before.
- **Open a saved copy**, **Start my own tree** and **Bring back the sample family** are gone from the menu. A file cannot replace a tree that other people share, and the server lets nothing be removed. Starting a tree is offered where it applies: to an account that is in no tree yet. The sample family is loaded by the project owner, below.

## Trying it without a hosted project

`npm run dev`, then open the address with `?practice` added. The dev server keeps a practice tree in a database of its own, built from the same migrations, and no email is sent: the "check your email" screen offers to open the link. `arjun@example.com` signs in as Arjun of the practice tree, `rohit@example.com` as Rohit, and so on by first name; any other address is an account in no tree. The practice tree starts afresh when the dev server restarts. None of this is in the built app.

## For the project owner

These need the owner's own access. Each reads its secret from the environment and never prints or stores it.

**Dashboard, once.** Under Authentication, URL Configuration, add the address the app is opened at to "Redirect URLs", for example `http://localhost:5184/**`, and set "Site URL" to it. The link in the email only comes back to an address listed there. Keep the list to addresses you run the app at: anyone can ask for a link that comes back to any address on it.

**Where the built app is put.** Give it an address of its own, not a folder of a site shared with other pages, since pages at the same address share the browser's storage. Have the host send the header `Content-Security-Policy: frame-ancestors 'none'`, which a page cannot set for itself; the built app also refuses to run inside another page.

**Emails.** Supabase's built-in email service is for trying things out: it sends only a few emails an hour for the whole project, and only to the email addresses of the project's own team. Relatives outside the team get no email until the project has its own email sending (Authentication, Emails, SMTP settings). The first email to a new address has the subject "Confirm Your Signup"; later ones, "Your Magic Link".

**The sample family.**

```bash
SUPABASE_DB_URL=... npm run seed
```

Loads the Sharmas and the Mishras, 58 people. `SUPABASE_DB_URL` is the "Session pooler" address from the project's Connect dialog, with the password filled in, the same one that applies the migrations. Running it again puts the sample back as it was and doubles nothing.

**Linking an account to a sample person.** Sign in to the app once with your email, so that the account exists. Then:

```bash
SUPABASE_DB_URL=... OPEN_TREE_EMAIL=you@example.com npm run attach
```

makes that account Arjun Sharma, the "you" of the prototype. `OPEN_TREE_PERSON=meena` picks someone else, by the ids in `src/data/sample.ts`. Whatever the account or the person was linked to before is unlinked. Only an account that has opened a link sent to that address counts.

**Two accounts, one person.**

```bash
SUPABASE_DB_URL=... SUPABASE_SECRET_KEY=... npm run two-accounts
```

Makes two throwaway accounts, links them to Aditi and Karan, signs in as each in memory, asks the server the same questions as each, prints every request and reply, and removes the accounts. It stops without changing anything if Aditi or Karan is already linked to an account. `SUPABASE_SECRET_KEY` is the project's secret key, from Settings, API keys.

The Supabase tool takes the database address on its command line, as it does when the migrations are applied, so while a command runs the address can be seen by other accounts on the same computer. Run these on a computer that is yours.

## What the screens cannot show yet

The server holds more than the prototype's screens know how to show. Until they are extended:

- **Which marriage came first, second or third**, and whether a couple is married or not. Every couple is drawn the same way.
- **That a marriage ended.** A couple that divorced or separated is not drawn as a couple and the two are not named as husband and wife; nothing says they once were. A marriage that ended when a partner died is drawn as before.
- **Step-parents recorded on their own.** The app names a step-parent only when they are married to a parent.
- **Setting the order of siblings.** The app reads the order but has no screen to set it. A relative added from the app has no place among their siblings yet; until someone sets it, the app falls back on the dates of birth it can see, and otherwise says "brother" rather than "elder brother".
- **The date of birth as two separately shared parts.** The edit form has one field. Someone who may see the birthday but not the year, such as an admin who is not close family, sees the day and month but cannot change the date.
- **Removing a person**, or correcting a parent or partner link. The server allows neither yet.
- **Who has an account.** The server does not say, so the app cannot tell beforehand that a change to someone's profile will be refused; it tries and reports.
- **A child's default for name and photo, to someone who cannot see the child's year of birth.** A child's name is shared with the family only, unless set otherwise. An admin who is not close family cannot see the year, so the edit form shows "Linked families" for a child whose level was never chosen. The server applies the right level either way.
- **Invitations**, claiming a profile, admin screens, and sign-in with Google or a phone number.
- **Family names and colours** cannot be changed from the app, and a new family is always marigold.
