# The database and who may read it

Phase 1 moves the family tree from one browser to a server. This page explains, in plain words, what the server stores and how it makes sure a relative reads only what they are allowed to.

The server is [Supabase](https://supabase.com), which is a Postgres database with sign-in in front of it. Everything described here is in one file, `supabase/migrations/20261213000000_family_tree.sql`. Nothing in the app uses it yet: sign-in screens, loading the tree from the server and invitations come in later slices.

## The idea in one paragraph

The prototype keeps the whole tree in the browser and hides what you may not see. That is a preview, not protection. On the server the rule is the other way round: every table refuses everything, and then a small number of rules open exactly what `src/lib/privacy.ts` would show. The browser never receives a detail it would have to hide. Someone who is not signed in receives nothing at all.

## Who you are to the database

A signed-in account acts as the one person it has **claimed**. One account, one person. An account that has claimed nobody sees nothing.

How near you stand to another person decides what you see of them, exactly as in the app:

| You are | Meaning |
| --- | --- |
| Yourself | The person your account has claimed |
| Close family | Their parent, child, partner, or brother or sister (sharing at least one parent) |
| Family | In the same family space |
| Linked family | In a family that is linked to one of yours |
| No connection | None of the above. You cannot tell that the person exists |

## The tables

**The shape of the tree**

| Table | What it holds |
| --- | --- |
| `families` | A family space: its name and colour |
| `people` | One row per person, holding only an id. Every detail is elsewhere, which is what lets a card be shown locked |
| `family_members` | Which families a person belongs to |
| `family_admins` | The members who look after a family |
| `family_links` | Pairs of families that have agreed to link |
| `parent_links` | Who is whose parent, marked as by birth or as a step-parent |
| `unions` | Couples: only the fact that two people are one |
| `union_details` | What else is known about a couple: married or not, the order among each partner's couples, the dates, and whether and how it ended |
| `person_claims` | Which account has claimed which person |

**A person's details**, one table per group, so that each group can be shared separately:

| Table | App name | Holds | Shared with, unless the person chooses otherwise |
| --- | --- | --- | --- |
| `person_identity` | Name and photo | Names, gender, photo, whether they have passed away and when | Linked families; the family only, for a child under 18 |
| `person_about` | About | Work, city, a few lines | Family |
| `person_heritage` | Roots | Gotra, kuldevta or kuldevi, native village, rashi, nakshatra | Family |
| `person_birthday` | Birthday | Day and month of birth | Family |
| `person_personal` | Age and blood group | Year of birth, blood group | Close family; the family, once the person has passed away |
| `person_contact` | Contact and social | Phone, email, WhatsApp, social accounts | Close family |
| `person_visibility` | Who can see this | The level a person chose for a group, where it differs from the default above | |

The date of birth is split in two on purpose. The app shows the birthday to the family but the age only to close family, so the day and month live in one table and the year in another.

## How each privacy level is enforced

Each details table has one rule: *a row is returned only if you stand near enough to that person for the level of that group.*

| Level | Who gets the row |
| --- | --- |
| Only me | The person themselves |
| Close family | The person and their close family |
| My family | Those, and everyone in a family space the person belongs to |
| Linked families | Those, and everyone in a family linked to one of the person's |

Three more things follow the app:

- **Name and photo are never narrower than the family.** A family always knows who its own members are.
- **A locked card stays locked.** When you may not see someone's name, you get none of their other groups either, even one they set wider. This is what the app's screens do, and it is slightly stricter than `canSee` in `privacy.ts` read on its own.
- **A locked card gives away only its place.** For someone in your tree whose name you may not see, you receive: that they exist, which of the families you can see they belong to, and the lines to their parents by birth, children and partner. Not their name, photo, gender, age, whether they have passed away, or anything else.

The rules are worked out once per request, starting from you: first everyone in your tree and how near each stands, then who shows each group. Each table then only checks whether a row's person is on that list.

## Family admins

An admin is a member of the family they look after. They see the structure of their family because they are in it. Being an admin opens **no** details: an admin reads exactly what any other relative standing equally near would read. Private groups stay private from them, and so will documents.

What being an admin does give is the right to edit profiles in their family, and only the groups they can see.

## Marriages, partners and step-parents

The prototype knows one kind of couple. The database holds more:

- **Several marriages for one person, in order.** Each couple records where it comes among each partner's couples: first, second, third.
- **A marriage that has ended**, by divorce, by separation or by a death, apart from one that has not.
- **Partners who never married**, whether they live together or only have a child together.
- **A child with one known parent.**
- **Step-parents**, recorded as their own kind of parent link, so one can exist whether or not any marriage is recorded.

The children of a couple are simply the people who have both partners as parents.

Who sees what:

| Fact | Who may read it |
| --- | --- |
| That two people are a couple now, or were until one of them died | Anyone who has both in their tree, as the app draws the line between them |
| The details of a couple: married or not, the order, the dates, whether and how it ended | The two partners, and anyone who may see the *Age and blood group* of **both** partners. By default that is their close family, and the whole family once both have passed away |
| That a couple who divorced or separated ever were one | Only those who may read its details |
| A parent link by birth | Anyone who has both people in their tree |
| A step-parent link | Anyone who may see the names of both people |

Who counts as close family:

- A current partner, married or not, is close family. So is a husband or wife who has passed away.
- Two people who have a child together count as partners even with nothing else recorded, as in the prototype.
- **Once a couple is recorded as divorced or separated, the two are no longer close family to each other**, child or no child. They stay as near as their families make them. Their children stay close to both.
- **A step-parent is not close family by that alone.** Neither are step-brothers and step-sisters. Half-brothers and half-sisters share a parent, so they are close, as in the prototype.

## What can be changed from the browser

Details are changed in place, a group at a time:

- A person edits their own profile.
- A parent by birth edits a child under 18.
- A family admin edits the profiles in their family.
- Nobody changes a group they cannot see.

Everything else goes through five functions, each of which checks the caller first:

| Function | What it does | Who may |
| --- | --- | --- |
| `start_family` | Starts a new tree with the caller as its first member and admin | An account that has not claimed anyone, once |
| `add_relative` | Adds a new parent, sibling or child of someone | Whoever may edit that person's profile |
| `add_relative` (partner) | Adds a new husband, wife or partner of someone | That person; or, if they have no account, whoever may edit their profile |
| `add_step_parent` | Records that someone already in the tree is a child's step-parent | Whoever may edit the child and may also act for the step-parent |
| `set_union` | Changes a couple's details, including recording that it ended | Whoever can read the details and may act for both partners |
| `set_visibility` | Chooses who can see one group | The person themselves. For a profile with no account, whoever may edit it, for groups they can see |

"Acting for" someone means being that person, or, where their profile has no account of its own, being allowed to edit it.

## What is refused, whoever asks

These would let someone see more than they should, so no rule allows them from a browser:

- Claiming a profile, or changing which profile an account has claimed. Invitations will do this in a later slice.
- Making yourself or anyone else an admin, or a member of a family.
- Linking two families.
- Joining two people who are already in the tree as parent and child, or as a couple. Either would make them close family.
- Changing who can see a group on a profile that has its own account, unless it is yours.
- Marking someone as passed away when you cannot already see their age and blood group. Doing so opens those to the family by default, so it would be a way to open them for yourself.
- Bringing a divorced or separated couple back together. It would make the two close family again.
- Removing anyone or anything.

The project owner can still do all of these with the secret key, which never goes to a browser.

## How this is tested

`npm test` runs the same migration file in a Postgres that runs inside the test process ([PGlite](https://pglite.dev), a development dependency). It needs no network, no Docker and no secret. The tests set that database up the way Supabase does, sign in as each person in turn the way Supabase presents a signed-in request, and compare:

- **Reading** (`src/db/reads.test.ts`, `src/db/levels.test.ts`). For every person in the test tree as the viewer, every row of every table is compared with what `src/lib/privacy.ts` says that viewer may see. This is done with the levels as stored, with every group of every person set to each of the four levels in turn, and with two random mixes. The test tree is the sample family of 58 plus 21 more people: unrelated families, a family linked to only one side, and a household with a divorce, a second marriage, a death, unmarried partners, a separated couple, a child with one known parent and two step-parents.
- **Writing** (`src/db/writes.test.ts`). The profiles each viewer can change are compared with the app's rule. Then every attack in the list above is tried and must be refused, and a battery of allowed and refused changes is run to check that no change ever shows the person making it a row they could not read before.
- **The rules themselves** (`src/db/catalog.test.ts`). Read from the database's own records: every table is closed by default, a browser that is not signed in has no rights at all, and a signed-in one has exactly the rights listed here. A new table or function without rules fails these tests.

The tests also loosen a rule on purpose and check that the comparison notices.

`node scripts/check-hosted.mjs` asks the hosted project for every table and function with only the publishable key and prints each reply.

## Applying it to the hosted project

The migration is applied with the Supabase command-line tool. It needs the database's connection address, which contains the database password, so it is run by the project owner and never stored in this repository:

```bash
npx --yes supabase@3.6.0 db push --remote="$SUPABASE_DB_URL" --yes
```

`SUPABASE_DB_URL` is the "Session pooler" address from the project's Connect dialog, with the password filled in.

## Decisions still open

Where the project had no rule, the stricter choice was made. Each of these is a question for the project owner:

1. **Gender on a locked card.** The app names the relation on a locked card (niece, nephew), which gives away gender. The database treats gender as part of *Name and photo*, so it is hidden with the name.
2. **Order of brothers and sisters.** The app places siblings eldest first and names elder and younger uncles, using birth years that the privacy rules hide. The database does not hand out the order where it hides the year.
3. **A locked card with a wider group.** If someone's name is for the family only but another group is set to linked families, the database follows the app's screen and shows a linked family nothing.
4. **Who sees a couple's details.** The partners, and anyone both partners let see their *Age and blood group*.
5. **A divorce or separation is hidden** from everyone who may not read the couple's details, and ends the two being close family.
6. **Step-parents are not close family.** They see what the family sees.
7. **Who may record a marriage.** Only with a new person, and only by the person marrying or someone acting for a profile with no account. Two people already in the tree cannot be joined from the browser, and neither can two people who both have accounts change their marriage, until there is a way for both to agree.
8. **Who may record that someone has passed away.** Only someone who can already see their age and blood group.
9. **Levels of someone else's profile.** Never, once that profile has an account. Before that, whoever may edit it, and only so that they can still see the group afterwards.
10. **A person someone just added.** The prototype opens the edit form straight away. On the server, the one who added a relative can go on editing them only if they are an admin, or the relative is their child under 18. The functions take a name, gender, date of birth and whether the person has passed away, so those can be given at the start.
11. **A child added with a partner from another family** joins both families, as in the prototype, without the other family's admins being asked.
12. **Adding a second parent does not record a marriage** between the two parents. The prototype does.
13. **Starting a family is open** to any signed-in account, once, as "Start my own tree" is in the prototype.
14. **Nothing can be removed** from the browser yet, and a parent or partner link cannot be corrected once made.
15. **The day someone turns 18** is taken from the server's clock, which runs on UTC, not the viewer's device.
16. **For the invitations slice.** Whoever claims a profile becomes close family to that profile's parents, children, partner and siblings. An admin can add a relative to anyone in their family, so inviting someone to claim such a profile hands them that closeness. Invitations need a rule for this.
