# The database and who may read it

Phase 1 moves the family tree from one browser to a server. This page explains, in plain words, what the server stores and how it makes sure a relative reads only what they are allowed to.

The server is [Supabase](https://supabase.com), which is a Postgres database with sign-in in front of it. Everything described here is in the files under `supabase/migrations/`: the first holds the tables and rules, the second two decisions made afterwards, the third makes the order of siblings a stored fact, and the fourth closes what a review of the third found. Three more add invitations, claiming a profile, asking before linking, family admins handing the role on, and removing a person softly (see "Invitations, claims and requests" below), a seventh makes a claim that nobody has finished answering end after 28 days, and two more let a new partner also be a parent and add the time and place of birth (see "A partner who is also a parent" and "Time and place of birth" below), and an eleventh remembers that something changed, for "Last change" and the changes thread on the home screen (see "The changes thread" below), and a twelfth adds the titles and frames a family shares around a branch of its tree (see "Family blocks" below). The app reads and changes the tree through all of it; see "The screens for invitations, requests, admins and removing" at the end of the page for what the app shows.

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
| `people` | One row per person, holding an id and a gender. Every other detail is elsewhere, which is what lets a card be shown locked |
| `family_members` | Which families a person belongs to |
| `family_admins` | The members who look after a family |
| `family_links` | Pairs of families that have agreed to link |
| `parent_links` | Who is whose parent, marked as by birth or as a step-parent |
| `sibling_places` | The place of each child among a parent's children. No browser reads it directly; `sibling_order` turns it into first, second, third |
| `unions` | Couples: only the fact that two people are one |
| `union_details` | What else is known about a couple: married or not, the order among each partner's couples, the dates, and whether and how it ended |
| `person_claims` | Which account has claimed which person |
| `claim_holds` | For each relative added, the people with accounts whose agreement is needed before the profile can be claimed, and who added the relative. Usually nobody is waited for. No browser reads it |
| `invitations` | One row per invitation: which profile, who made it, when it runs out, and a hash of the code. The code itself is never kept. No browser reads it |
| `claim_attempts` | An account that used an invitation and waits for the relatives who have to agree. No browser reads it |
| `requests` | A question put to one person with an account, which they accept or decline. No browser reads it; `my_requests` and `my_sent_requests` answer for it |
| `removed_people` | People who have been removed and are hidden from everyone. No browser reads it |
| `family_blocks` | A title, and a frame, for one branch of a family's tree: a couple or one person to hang from, the family it belongs to and the name the family gave it. Readable by the family's members, written only through functions |
| `tree_events` | That something changed, with who, where and when, and never what. No browser reads it; `my_activity` answers for it |

**A person's details**, one table per group, so that each group can be shared separately:

| Table | App name | Holds | Shared with, unless the person chooses otherwise |
| --- | --- | --- | --- |
| `person_identity` | Name and photo | Names, photo, whether they have passed away and when | Linked families; the family only, for a child under 18 |
| `person_about` | About | Work, city, a few lines | Family |
| `person_heritage` | Roots | Gotra, kuldevta or kuldevi, native village, rashi, nakshatra | Family |
| `person_birthday` | Birthday | Day and month of birth, and the time and place of birth | Family |
| `person_personal` | Age and blood group | Year of birth, blood group | Close family; the family, once the person has passed away |
| `person_contact` | Contact and social | Phone, email, WhatsApp, social accounts | Close family |
| `person_visibility` | Who can see this | The level a person chose for a group, where it differs from the default above | |

**Time and place of birth** are two more optional columns of `person_birthday` (`birth_time`, `birth_place`), so they have exactly the rules of the day and month: the same level, the same people reading them and the same people changing them, at every level. They are with the day and month, not the year, because they say nothing about age and belong with the day a family shares. `birth_time` is a clock time without a time zone (`time(0)`, written 05:30 in the app): it is the time on the clock where the person was born, which is what a horoscope asks for, and a zone would suggest it can be turned into another place's time. The database refuses anything that is not a time of day. `birth_place` is short text of at most 200 characters, like a city. Changing either needs sight of the year of birth, as changing the day and month does, because the row is one row.

The date of birth is split in two on purpose. The app shows the birthday to the family but the age only to close family, so the day and month live in one table and the year in another.

## How each privacy level is enforced

Each details table has one rule: *a row is returned only if you stand near enough to that person for the level of that group.*

| Level | Who gets the row |
| --- | --- |
| Only me | The person themselves |
| Close family | The person and their close family |
| My family | Those, and everyone in a family space the person belongs to |
| Linked families | Those, and everyone in a family linked to one of the person's |

Reading is granted column by column, never for a table as a whole. Postgres keeps a few bookkeeping columns on every table that show which rows a recent change touched and where a row sits; a role that may read a whole table may read those too, and they are outside the rules. Granting each ordinary column by name leaves them out. A later migration that adds a table or a column must end with `select private.grant_reading('public.the_table');` as well as `select private.keep_no_statistics();`.

Three more things follow the app:

- **Name and photo are never narrower than the family.** A family always knows who its own members are.
- **A locked card stays locked.** When you may not see someone's name, you get none of their other groups either, even one they set wider. This is what the app's screens do, and it is slightly stricter than `canSee` in `privacy.ts` read on its own.
- **A locked card gives away only what is needed to place and name it.** For someone in your tree whose name you may not see, you receive: that they exist, their gender, which of the families you can see they belong to, the lines to their parents by birth, children and partner, and which of two siblings is the elder. That is what lets the app say "niece" or "elder uncle" on a locked card. Not their name, photo, age, year of birth, whether they have passed away, or anything else.
- **Which sibling is the elder is an order, not a date, and it is stored on its own.** For each parent, the children you can see are numbered eldest first. Children you cannot see are left out before numbering, so a gap cannot give one away. The order is set on purpose, by the parent or by one of the children, and nothing recalculates it when a date of birth changes. If it were worked out from the dates each time, someone who may change one child's date could move it about, watch the order, and find a brother's or sister's hidden date.

The rules are worked out once per request, starting from you: first everyone in your tree and how near each stands, then who shows each group. Each table then only checks whether a row's person is on that list.

## Family admins

An admin is a member of the family they look after. They see the structure of their family because they are in it. Being an admin opens **no** details: an admin reads exactly what any other relative standing equally near would read. Private groups stay private from them, and so will documents.

What being an admin does give is the right to edit profiles in their family, and only the groups they can see.

An admin can make another member of the family an admin (`make_admin`), and can step down (`step_down`). Nobody takes the role from someone else, and the last admin cannot leave: a family always keeps one admin who can be seen. The new admin must have an account, because a profile with none would hand the role to whoever claims it later. Neither call changes what anyone reads; the tests read every table as eight different people before and after and compare.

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
| That a marriage ended in a death | Whoever can see that the husband or wife has passed away |
| That a couple divorced or separated: that they were one, and that it ended | The two partners, the people both chose (next row), and anyone in a family space that both partners belong to |
| How it ended, divorce or separation, and the other details of a couple: married or not, the order, the dates | The two partners, and anyone who may see the *Age and blood group* of **both** partners. By default that is their close family, and the whole family once both have passed away |
| A parent link by birth | Anyone who has both people in their tree |
| A step-parent link | Anyone who may see the names of both people |

A couple is only ever shown to someone who has both partners in their tree. Two people who parted and share no family space are no longer in each other's tree, so neither is shown the other, nor the couple.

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
- The day and month of birth can be changed only by someone who can also see the year. Together they decide who counts as under 18, and so who sees a child's name.

Everything else that changes the tree goes through functions, each of which checks the caller first. The first six are older; the others are described under "Invitations, claims and requests", "Removing a person" and "Family admins".

| Function | What it does | Who may |
| --- | --- | --- |
| `start_family` | Starts a new tree with the caller as its first member and admin | An account that has not claimed anyone, once |
| `add_relative` | Adds a new parent, partner, sibling or child of someone. A partner can also be named the other parent of that person's children who have only one parent by birth (`parent_of`, see below) | Whoever may act for that person, as long as nobody else with an account gains a close relative by it (see below) |
| `add_step_parent` | Records that someone already in the tree is a child's step-parent | Whoever may act for both the child and the step-parent |
| `set_union` | Changes a couple's details, including recording that it ended | Whoever can read the details and may act for both partners |
| `set_visibility` | Chooses who can see one group | The person themselves. For a profile with no account, whoever may edit it, for groups they can see |
| `set_sibling_order` | Says in which order a person's children were born, eldest first | That person, or one of those children. They are close family to every one of the children, so they see them all. An admin who is neither cannot, because they may not see every child |
| `create_invitation(profile_id)` | A code that lets an account claim a profile with no account | Whoever may act for that profile |
| `preview_invitation(code)`, `redeem_invitation(code)`, `my_claim()`, `cancel_claim()` | Looking at, using, following and giving up a claim | An account with no profile |
| `my_invitations()` | The invitations the caller made or may act for | Any account |
| `ask_to_add_relative(...)`, `ask_to_change_union(...)`, `answer_request(request_id, accept)`, `withdraw_request(request_id)`, `my_requests()`, `my_sent_requests()` | Asking before linking | See above |
| `make_admin(family_id, person_id)`, `step_down(family_id)` | Handing on the admin role, and stepping down | An admin of that family |
| `remove_person(person_id)`, `restore_person(person_id)`, `my_removed()` | Removing a person from sight and bringing them back | See "Removing a person" |
| `rename_family_block(family_id, person_id, partner_id, title)`, `remove_family_block(block_id)` | Making a block from a couple, naming or renaming one, and taking a row away | An admin of that family; see "Family blocks" |
| `my_activity(page_size, before)` | The changes the caller may know of, newest first | Any account with a profile; see "The changes thread" |

A relative added through `add_relative` has no place among their siblings until someone sets one. Until then the app can say "brother" but not "elder brother".

Gender is changed on the card itself, by whoever may change the name.

Two more functions only read. They answer like tables, and exist because what they return depends on who is asking:

| Function | What it returns |
| --- | --- |
| `sibling_order` | For each parent in your tree, the place of each child you can see among that parent's children, eldest first |
| `ended_unions` | The couples you may know to have ended, and whether a death ended them |

**Acting for** someone means being that person, or, where their profile has no account of its own, being allowed to edit it.

**Nobody with an account is given a relative behind their back.** A new relative becomes close family to others already in the tree, and whoever later claims the new profile inherits that closeness. So, apart from the caller, none of the people who gain a close relative may have an account:

| Adding a | Who gains a close relative |
| --- | --- |
| Child | The other parent if one is named, and the children either parent already has, who gain a brother or sister. The other parent must already be the first one's partner, or share a child with them |
| Sibling | The person's parents by birth, and those parents' other children |
| Parent | The parent the person already has |
| Partner | Nobody else, unless children are named as the partner's too: each of those gains a parent |

In practice: an admin can build out the part of the tree where nobody has an account yet, and any member can add their own parents, partner, brothers and sisters and children while those around them have no account. What cannot be done yet is anything that gives a new close relative to someone else who has an account: naming a second parent who has their own account, adding a second child once the first has an account, or adding a brother or sister of someone whose parents have accounts. Those need a way to ask the other person, which comes with invitations.

A refusal is only given when the caller can see both the person with the account and why that person would gain a relative. Otherwise a refusal would tell the caller something they cannot see: that a person exists outside their tree, or that someone they can see is the child of a parent they cannot. In those cases the addition goes through, and the new profile is put **on hold** for that person:

- it cannot be claimed until they have agreed, since claiming is what would make an account close family to them;
- until then it is not in their tree at all, so nobody can put a made-up relative, or words of their own, in front of someone who was never asked.

A hold is lifted only by the account it waits for. That account is sent a request (see `my_requests`) that says how the new profile stands to them, child, parent, partner or brother or sister, and who added it where they can see that person. They agree, and the profile appears in their tree, or refuse, and it stays hidden from them and can never be claimed. Nobody else can answer for them, and the person who added the relative is never told that anyone was asked. The project owner can still change the list with the secret key.

The new person joins those of the same families that the caller belongs to. Nobody places a profile in a family they have no part in. Someone adding a relative of another person is refused whenever the new profile would end up in no family the caller belongs to, whether that other person is in a family the caller cannot see or in none.

## A partner who is also a parent

Adding a partner records only the couple. When the person has children with one parent by birth, `add_relative` and `ask_to_add_relative` take a list, `parent_of`, of those children who are also the new partner's. Each one must be the person's own child, be in the caller's tree, and have exactly one parent by birth, not counting a parent who was removed. If any one is not, the whole call is refused with one plain message, whatever the reason: "These children cannot be given another parent here." Naming children for anything but a partner is refused too. The new parent links follow the rules for any other relative: a child who has an account, and is not the caller, gains a close relative, so `add_relative` refuses and `ask_to_add_relative` asks them. Either way the new profile is on hold for them until they agree, and if they decline, the links, the couple and the profile are taken back. The caller needs no right over the child beyond acting for the parent: a parent may name their own child, even one with an account, because the child is asked. The app lists those children, ticked, under "Also the mother of …" or "Also the father of …", worded by the gender chosen for the partner. Unticking a child covers a second marriage or a child born outside the marriage.

## Invitations, claims and requests

Every function here is for a signed-in account, not for a guest sign-in, and each refuses in the same words whether or not people the caller cannot see are involved.

**Invitations.** Whoever may act for a profile with no account (a family admin, or the parent of a child under 18) makes an invitation with `create_invitation`. It returns a code, once; the database keeps only a hash, so nobody who reads it, the project owner included, can use the codes in it. The code works once and runs out after seven days. A newer invitation for the same profile ends the older one. Making one tells the caller nothing about who waits for the profile. `my_invitations` lists them without the codes. `preview_invitation` shows the profile's name and who made the invitation, so the person can check it is theirs before using it. Whoever holds the code is trusted with that name, because the person who made it chose to hand it over.

**Claiming.** `redeem_invitation` is used by an account that has no profile yet. A wrong, used, replaced or expired code, a profile that has an account, a guest, or an account that already has a profile or is already waiting: all are refused in the same words. The one exception is an account that started a tree of its own and has nobody else in it (one person, no parents, children or couple, sharing no family with anyone, not removed): it may preview and use a code. When the claim goes through, the account lets go of the person it started, which is not deleted and stays with its family and no account; if that tree gains someone while the claim waits, the claim ends. An account with a real linked person is refused exactly as before. This is in `20261214080000_solo_account_may_join.sql`, not yet applied.

Claiming a profile makes the account close family to its parents, children, partner and brothers and sisters, who then see each other's close-family details. So **every one of those who already has an account must agree first**, except the person who made the invitation, who agreed by making it. If nobody has to be asked, the account claims at once (`claimed`). Otherwise it waits (`waiting`), each of them is sent a request, and the claim completes when the last one accepts. One refusal ends it (`declined`) and the code is used up; the family can make a new one. **A claim that nobody has finished answering ends 28 days after it started** (`expired`), in the same way: the questions put to the relatives are taken back, the account is free to use another code, and the family can make a new invitation, which asks the same relatives again. Nothing runs on a clock. A waiting claim is ended the next time something that depends on it is used (using or previewing a code, answering a request, giving a claim up), and `my_claim` and `my_requests`, which only read, already say `expired` and leave the old question out, so everyone reads the same whether or not the ending has been written down yet. A call that is refused undoes what it wrote, so the ending may be written down by a later call rather than by the one that noticed it. A close relative who gets an account while the claim waits is asked too. The account waiting can give up with `cancel_claim`, and sees how it is going with `my_claim`, which says nothing about who was asked. A profile on hold waits first for the hold to be released (see above), then for the relatives. Until a claim completes the account reads nothing at all.

**Asking before linking.** Where `add_relative` or `set_union` refuse because another person with an account must act, there is now a way to ask them:

- `ask_to_add_relative` takes the same arguments as `add_relative`. The new profile is added, put on hold for each person with an account who would gain a close relative, and each of those the caller can see is asked. Nothing changes for them until they accept: until then the new profile is not in their tree at all, so they read not one row more. If they accept, it appears. If one of them refuses, or the caller takes the request back with `withdraw_request`, the links it made are taken back, and the new profile with them if nothing else has been attached to it. It refuses when nobody the caller can see needs asking, which says nothing about people they cannot see: those are put on hold in both cases, as `add_relative` does.
- `ask_to_change_union` takes the same arguments as `set_union`, for a couple of whom the caller is one and the other has an account. The other partner is shown exactly what is proposed and nothing changes until they accept. The rules are checked again when they accept. A death cannot be recorded for someone who has an account, and a couple that has parted still cannot be brought back together.
- `answer_request` accepts or declines a request addressed to the caller, once, and nobody else can. `my_requests` lists the ones addressed to the caller, and `my_sent_requests` the ones the caller made to people they can see.

A hold put on a relative for someone the caller cannot see is a request too, but it is not in `my_sent_requests`: the caller must not learn that anyone was asked.

## Removing a person

`remove_person` hides a person from everyone. Nothing is deleted, and their children, parents and marriages stay: a child keeps the remaining parent, and the others read the tree as if the person were not there. It is allowed:

- to whoever added the person, or an admin of one of their families, if the person has no account;
- to the person themselves, if they have an account, and to nobody else.

The caller must be able to see the person. The refusal is the same whether the person does not exist, is out of sight, is already removed, has an account that is not the caller's, or is not the caller's to remove. The one other refusal is for the last admin of a family the caller belongs to, who must hand the role on first. A removed person is left out of everyone's tree, and every rule reads from the tree, so no table, no function and no row count shows them. An account whose person was removed sees nothing and can do nothing a profile would allow until it brings itself back. A claim waiting for the person ends, and its invitation can no longer be used.

`restore_person` brings them back, and the same people may: the person themselves, or whoever added them or looks after one of their families. A removed person is out of everyone's sight, so it cannot ask whether the caller can see them; it asks whether the caller added them or looks after one of their families. A person who was never removed is refused like one who does not exist. `my_removed` lists those the caller may bring back, with their names, which the caller already knows.

## The changes thread

The home screen shows "Last change, by X" and a thread of what changed. `tree_events` remembers *that* something changed and nothing more:

| Column | Holds |
| --- | --- |
| `family_id` | A family the change belongs to. One row for each family the person was in at the time. For a couple, the families of either partner; for an admin, the family looked after |
| `kind` | Person added, details changed, couple changed, admin made, admin stepped down, person removed, person brought back |
| `subject_id` | The person it happened to. For a couple, the first of its two partners |
| `actor_id` | The signed-in profile that did it |
| `field_group` | Only for details: which group, such as contact or age and blood group |
| `union_id` | Only for a couple |
| `at` | When, to the millisecond |

There is no value in it, no name and no text of any kind: the tests check that every column is an id, a time, or one of two fixed lists. It adds one column beyond the ones the plan named, `union_id`, which a couple needs to be told apart from its partners' other couples.

**Writing.** Triggers write a row, and only when a signed-in profile is acting. Nothing is written for the project owner's own scripts (the seed, the attach script, a change made straight in the database), or for an account that has not claimed a profile, guest or not: that includes the moment `start_family` makes the first person, so a new tree reads "No changes recorded yet" until its first edit. Nothing is filled in for the past, so a tree that existed before this migration reads the same until the next edit. What is logged:

- A change to any group of details, when its values really changed. Writing the value a row already holds is not a change. Changing gender counts as a change to name and photo. The details given to a person while they are being added are not logged separately: adding them is.
- A person put into a family, which is how a new relative arrives.
- A couple recorded, or its details changed, including that it ended. Recording a partner is one change, not two.
- A family admin made, or stepped down. The role given to the first member of a new tree, and the role dropped when someone claims a profile, are not choices an admin made, and are not logged.
- A person removed, or brought back.

Not logged: changing who can see a group (`set_visibility`), and the links between people that no kind above covers, such as recording a step-parent or setting the order of siblings.

**Reading.** `my_activity(page_size, before)` is the only way in; the table itself is closed like the other six. A row is returned only if all of these hold at the moment of asking:

1. the subject is in the caller's tree, so a removed person's events, the removal itself included, are out of sight until they are brought back, and a profile on hold is out of sight of the people it waits for;
2. the family is one of the caller's own families (not one only linked to them);
3. for a change to details, the caller may read that group of that person, as `visible_people` decides for the table itself, which includes the name; for a change to a couple, the caller may read the couple's details, as for `union_details`.

So a change to a phone number is invisible to everyone who cannot read that person's contact group, and a change to age or blood group to everyone who cannot read that one. The rule is applied when the caller asks, not when the change was made: if a person later opens a group to more people, those people see the earlier changes to it, and if they close it, the changes disappear again. Neither widening nor narrowing is logged. "Last change" is the newest row a caller may read, worked out for each caller; it is not stored, and there is no column for it on a family.

The actor is named only where the caller may read the actor's name: otherwise the change comes back without one. A change made at the same moment to several of the caller's families is one row, with those families. A page is at least `page_size` rows (1 to 100, 20 if not given), and holds every change made in the very same millisecond as its last, so that asking for the next page with `before` set to the last time shown never skips one.

## Family blocks

The tree draws a frame and a title around a branch. It finds some on its own: a daughter who married into another surname gets a folded block holding her husband, her children and their families, called by that surname. Those need no row. `family_blocks` holds only what a family chose, in `20261220090000_family_blocks.sql`, not yet applied to the hosted project.

| Column | Holds |
| --- | --- |
| `family_id` | The family the block belongs to. Everyone in it reads the same row |
| `anchor_a`, `anchor_b` | The couple the block hangs from, the smaller id first as in `unions`, or one person when `anchor_b` is empty |
| `title` | What the family calls it, 1 to 80 characters, no padding. Hindi and English alike |
| `created_by`, `created_at` | The profile that made the row, and when |

One row for one anchor in one family. A row does one of two things, and the tree tells which:

- if the anchor already has an automatic block, the row only **gives it a title**, and the title wins over the surname;
- if not, the row **makes a block** from the couple, anchored on whichever of the two has parents in the tree, so there is somewhere to hang a pill. A couple with no parents in the tree (the top of the tree) cannot be grouped; the app does not offer it.

Taking the row away puts an automatic block back to its surname and removes a made one.

**Who reads.** A member of the family, for a block whose people are all in their own tree. So a person who was removed, or a family the viewer does not belong to, shows nothing; a family linked to another does not read the other's blocks. It is only a frame and a title: it adds no column to any other table, and the tests read every other table as eight people before and after a block is made and compare. Who may see what inside a block does not change.

**Who writes.** Only an admin of the family, and only through two functions. Nobody inserts, updates or deletes the table directly, not even an admin, as with every table that holds the shape of the tree.

- `rename_family_block(family_id, person_id, partner_id, title)` makes the row for that couple (or that one person, when `partner_id` is empty) or changes its title. The caller must be an admin of the family; the person, or the partner, must belong to the family; both must be in the caller's tree; and a pair must be a couple, a recorded one or two parents of the same child. Giving it again changes nothing but the title. One refusal for all of these: "You are not allowed to do this." A title that is empty or longer than 80 characters once trimmed is refused in words ("A block's name must be between 1 and 80 characters."). It returns the block's id.
- `remove_family_block(block_id)` deletes the row, for an admin of its family who can see its people. Same refusal for a block that does not exist.

**Open or closed** is each viewer's own and stays in the browser, as before. It is not stored here.

**What is not recorded.** Making, renaming or removing a block is not an entry in the changes thread. The hosted project that has not had this migration yet simply has no blocks: the app reads the table, and carries on without it if it is missing.

## What is refused, whoever asks

These would let someone see more than they should, so no rule allows them from a browser:

- Claiming a profile, or changing which profile an account has claimed, except by using an invitation and the agreement it needs.
- Making yourself an admin, or anyone a member of a family. An admin can make another member an admin; nobody else can.
- Linking two families.
- Joining two people who are already in the tree as parent and child, or as a couple. Either would make them close family.
- Changing who can see a group on a profile that has its own account, unless it is yours.
- Bringing a divorced or separated couple back together. It would make the two close family again.
- Giving someone who has an account a new parent, child, sibling, partner or step-parent without them. `add_relative` refuses; `ask_to_add_relative` asks them instead.
- Changing a child's birthday without being able to see their year of birth.
- Writing a family block directly, or by someone who does not look after the family. See "Family blocks".
- Deleting anyone or anything. A person can be removed from sight, and brought back (see "Removing a person").

The project owner can still do all of these with the secret key, which never goes to a browser.

## How this is tested

`npm test` runs the same migration file in a Postgres that runs inside the test process ([PGlite](https://pglite.dev), a development dependency). It needs no network, no Docker and no secret. The tests set that database up the way Supabase does, sign in as each person in turn the way Supabase presents a signed-in request, and compare:

- **Reading** (`src/db/reads.test.ts`, `src/db/levels.test.ts`). For every person in the test tree as the viewer, every row of every table, and of the two functions that answer like tables, is compared with what `src/lib/privacy.ts` says that viewer may see. The order of siblings is also checked against the app's own "who is older" for every pair, so the app would name every relation as it does today. This is done with the levels as stored, with every group of every person set to each of the four levels in turn, and with two random mixes. The test tree is the sample family of 58 plus 21 more people: unrelated families, a family linked to only one side, and a household with a divorce, a second marriage, a death, unmarried partners, a separated couple, a child with one known parent and two step-parents.
- **Writing** (`src/db/writes.test.ts`). The profiles each viewer can change are compared with the app's rule. Then every attack in the list above is tried and must be refused, and a battery of allowed and refused changes is run to check that no change ever shows the person making it a row they could not read before.
- **The rules themselves** (`src/db/catalog.test.ts`). Read from the database's own records: every table is closed by default, a browser that is not signed in has no rights at all, and a signed-in one has exactly the rights listed here. A new table or function without rules fails these tests.

- **Invitations, claims and requests** (`src/db/invitations.test.ts`, `requests.test.ts`). An invitation used twice, expired, replaced or by the wrong account; a claim that needs every close relative to agree, and ends at the first refusal; a request answered by someone it was not addressed to; a profile on hold released only by the account it waits for; a marriage between two accounts changed only after both agree. Each refusal is compared with the same call about a person who does not exist, and with the same call when a hidden relative with an account stands behind the profile.
- **Admins** (`src/db/admins.test.ts`). Becoming an admin changes nothing anyone reads, and the new admin edits exactly the groups the app's rules allow; the last admin cannot step down.
- **Removing people** (`src/db/removal.test.ts`). After a removal, every table and function is read as twelve people and compared with the app's rules for a tree without that person; restoring returns exactly what was there. Who may remove and restore, the same refusal for people out of sight, and the last-admin rule.
- **A partner who is also a parent, removed parents, time and place of birth** (`src/db/partnerParents.test.ts`). The case of a grandfather's second wife, with the child ticked and unticked and what the grandchild reads; every way a list of children is refused, in one message; a child with an account asked and, on a refusal, taken back; a removed parent no longer blocking a new one, and restoring refused when it would make three; time and place hidden from exactly those who cannot read the birthday, at each level, also compared for every viewer in `reads.test.ts` and `levels.test.ts`.
- **The changes thread** (`src/db/activity.test.ts`, `src/lib/activity.test.ts`). `my_activity` is run as every person in the test tree and compared with `src/lib/privacy.ts`, with every one of the six groups at every one of the four levels on thirteen people who each change their own profile, so a change is told to exactly those who may read that group. Then the cases the plan names: a change to a contact number, or to age or blood group, reaches nobody who cannot read that group, nor shows as anyone's "last change", and nothing handed back holds the value; a removed person's events vanish for everyone and return on restore; nothing is written for the owner's scripts, an account with no profile; changing who sees a group is not logged; a new relative is one event, and a new partner two; the actor is hidden from those who may not read their name; a profile on hold is hidden from the account it waits for; paging does not skip or repeat; and the table has no column that could hold a value or text. Several of the rules were loosened on purpose to check that these tests notice.
- **Applying to a project that already holds data** (`src/db/migrate.test.ts`). Existing holds become requests.

The tests also loosen a rule on purpose and check that the comparison notices.

An independent review tried to break the rules from the SQL alone, in three rounds on the first migration and one on the second. On the second it found that an order worked out from dates of birth lets someone who may change one sibling's date find another's hidden date; the third migration stores the order instead. A fresh reviewer then went through the third: setting the order could be made to fail in a way that printed the stored places, an admin could reorder children past ones they cannot see, and a refusal when adding a relative gave away a hidden relative with an account. The fourth migration closes those, and was itself reviewed three times by fresh reviewers before being applied. What those rounds found that leaked is fixed in it: the last round found that Postgres's bookkeeping columns were readable and showed which cards another person's change had locked, and that recording a step-parent could be refused because of someone the caller cannot see. What was left is listed under "Decisions still open", items 21 to 21h. The last fixes have not themselves been reviewed.

The three migrations after those (invitations and requests, admins, removal) had one round of review by a fresh reviewer who saw only the migration files. What it found that leaked or widened access is fixed: a close relative who had removed themselves was left out of a claim and could come back to find someone new close to them; two claims on relatives of each other could both go through at once; whoever claimed a profile inherited its admin role; a request or a deletion could still reach a removed person; a removed inviter's code still worked; a removed account could use a code; and a second use of a code at once could print a table's key. The rest is listed below as items 23 to 31. The fixes have not themselves been reviewed. What it found is fixed and each fix has a test: made-up relatives of people with accounts, a child's age inferred or changed through the birthday, a new profile placed in a family the caller has no part in or in no family at all, and row-count estimates that gave away values in rows the asker could not read. The last is why the tables keep no statistics about their contents, and why a later migration that adds a table or column must end with `select private.keep_no_statistics();`.

The same tests pass on Postgres 16, 17 and 19.

`node scripts/check-hosted.mjs` asks the hosted project for every table and function with only the publishable key and prints each reply.

## Applying it to the hosted project

The migration is applied with the Supabase command-line tool. It needs the database's connection address, which contains the database password, so it is run by the project owner and never stored in this repository:

```bash
npx --yes supabase@3.6.0 db push --remote="$SUPABASE_DB_URL" --yes
```

`SUPABASE_DB_URL` is the "Session pooler" address from the project's Connect dialog, with the password filled in.

The hosted project is "OpenTree" in Mumbai (`ap-south-1`), at `https://msvyqbyhxywtepamntus.supabase.co`. Its publishable key, which is meant to be public, is in `scripts/check-hosted.mjs`. Mumbai is the nearest region for relatives in India: a first request from Delhi takes about 0.1 seconds.

All four migrations were applied to it on 13 December 2026. Afterwards `node scripts/check-hosted.mjs` passed: all 18 tables are there, and every read, every write and all eight function calls from a browser that is not signed in were refused. What a signed-in relative can read has only been checked in the tests so far, since the app has no sign-in yet.

The seven migrations after those, `20261214000000_invitations_and_requests.sql`, `20261214010000_family_admins.sql`, `20261214020000_remove_people.sql`, `20261214030000_claims_run_out.sql`, `20261214040000_partner_is_a_parent.sql`, `20261214050000_birth_time_and_place.sql` and `20261214060000_changes_thread.sql`, have not been applied yet. The checking script reads the migrations itself, so it will cover their new tables and functions. `20261220090000_family_blocks.sql` is written and tested and has not been applied either.

An earlier project in Sydney (`ap-southeast-2`) received the first migration on 13 December 2026 and passed the same check: all 16 tables were there, and every read, write and function call from a browser that is not signed in was refused. It was about three times slower from Delhi and has been replaced; nothing in this repository points at it any more.

## What the app cannot show yet

The screens now show several marriages in order, marriages that ended, partners who did not marry, and a step-parent recorded on their own ([Family shapes on the screens](shapes.md)). They still cannot show or record:

- that two parents have parted when no marriage between them is recorded. The tree draws a couple line between any two people who share a child;
- a couple or a parent the viewer may not see. The tree is drawn from the part the server sends;
- the date of birth as two separately shared parts. The edit form has one field for it.

A child with one known parent already works in the prototype.

## Decisions made

The project owner decided these on 13 December 2026. The second migration, `20261213210000_gender_order_and_ended_marriages.sql`, puts them into the rules.

1. **Gender and the order of brothers and sisters are visible to anyone who can see the card at all**, locked or not, so that relation names (niece, nephew, ताऊ, चाचा) stay correct. The order is elder or younger among siblings, not the year of birth, which stays with *Age and blood group*.
2. **Someone who shares a family space with both partners can see that a marriage ended, but not how.** How it ended, by divorce or separation, stays visible only to the two partners and the people both chose, that is, those both let see their *Age and blood group*.

3. **Only a parent or one of the siblings may set the order of siblings. A family admin may not.** The parent and the children are close family to every one of the children, so they see them all; an admin may not see every child.
4. **A new profile is put on hold** when it is added next to someone who has an account and whom the person adding cannot see, or cannot see the reason for. It cannot be claimed until that person agrees, and until then they are not shown it.

Confirmed with them:

- "Shares a family space with both partners" means one family space that the viewer and both partners all belong to.
- A marriage that ended because a partner died is not private: whoever can see that the person has passed away can see it.
- A divorced or separated couple still stop being close family to each other.

## Decisions still open

Where the project had no rule, the stricter choice was made. Each of these is a question for the project owner:

**Reading**

1. *Decided, see above.* Gender on a locked card.
2. *Decided, see above.* Order of brothers and sisters.
3. **A locked card with a wider group.** If someone's name is for the family only but another group is set to linked families, `privacy.ts` alone says a linked family may see that group, while the app's screen shows a locked card. The database follows the screen and shows nothing. Is that right?
4. **Who sees a couple's other details** (married or not, which marriage came first, the dates). For now: the two partners, and anyone both partners let see their *Age and blood group*. That a marriage ended, and how, is decided above. Should the family also see whether a couple is married and which marriage came first?
5. **A divorce or separation ends the two being close family**, so a former husband no longer sees a former wife's phone number. Confirmed.
5a. **Two former partners who share no family space no longer see each other at all**, and so neither sees the record of their own ended couple. Should each still be able to read their own?
6. **Step-parents are not close family.** A step-parent and a step-child see of each other what the family sees. Should they count as close?
7. **The day someone turns 18** is taken from the server's clock, which runs on UTC, not the viewer's device.

5b. **What the order of siblings gives away.** It is visible by decision. Its cost: someone who can see one sibling's year of birth knows each other sibling was born before or after it.

**Writing**

7a. *Decided, see above.* Who may set the order of siblings. What remains: for a generation where nobody has an account, only the project owner can set the order for now.
7b. **A newly added relative has no place among their siblings** until someone sets one. The app will need to ask, or set it from the dates the person adding can see.
8. **Who may record a marriage.** Only together with a new person, and only by the person marrying, or by someone acting for a profile with no account. Two people already in the tree cannot be joined from the app. Two people who both have accounts can now change or end their marriage by asking, and the other must accept (`ask_to_change_union`). Should one partner alone be enough to record that a marriage ended? And should two people already in the tree be able to ask to be recorded as a couple?
9. **A recorded divorce or separation cannot be undone** from the app, not even by asking, because undoing it would make the two close family again. Only the project owner can correct a mistake.
10. **Nobody with an account is given a relative behind their back** (see above), and that includes brothers and sisters. The cost is real: a child's second parent cannot be named if that parent has an account; a parent cannot add a second child once the first has an account; and a sibling cannot be added once a parent or another sibling has an account. `add_relative` still refuses; `ask_to_add_relative` asks those people, who must all accept. Is that acceptable, or should, say, a parent be able to add their own children without asking the children they already have?
11. **Who may record that someone has passed away.** Whoever may edit the person's name and photo (migration `20261214070000_record_passing_with_identity.sql`, not yet applied to the hosted project). The earlier rule asked for the age and blood group too, because recording a death opens those to the family by default; it left someone who was added and later had to be marked as passed away unable to record it. Open: is it acceptable that an admin can thereby open the age and blood group of a living relative by marking them as passed away by mistake or on purpose? A level the person chose themselves is never changed by it.
12. **Who may change a birthday.** Only someone who can also see the year of birth.
13. **Levels of someone else's profile.** Never, once that profile has an account. Before that, whoever may edit it, and only so that they can still see the group afterwards.
14. **A person someone just added.** The prototype opens the edit form straight away. On the server, the one who added a relative can go on editing them only if they are an admin, or the relative is their child under 18. The name, gender, date of birth and whether the person has passed away can be given when adding.
15. **A new relative joins only the families the person adding them belongs to.** The prototype copies every family of the person they are added to. So a child added by a father who is only in his own family does not join the mother's family as well; the mother, or an admin of both, would have to add the child. A relative who would end up in no family the caller belongs to is refused.
16. **Adding a second parent does not record a marriage** between the two parents. The prototype does.
17. **Starting a family is open** to any signed-in account, once, as "Start my own tree" is in the prototype. Should it be by invitation only?
18. **Nothing is deleted** from the app. A person can be removed from sight and brought back, but a parent or partner link cannot be corrected once made.
19. **There is no limit** on how many relatives an account may add or how many photos it stores.

**For later slices**

20. *Decided by taking the stricter option, to be confirmed.* **What a claim needs.** Every close relative with an account must accept, except the person who made the invitation, and one refusal ends it. The milder choices would be one relative, or most of them. Should the one who made the invitation also have to accept? *Decided later:* a claim that nobody has finished answering runs out after 28 days.
21. **Who has an account.** Anyone can tell whether a person they can see has an account, because adding a relative next to such a person is refused: an admin for the members of their family, a member for their own parent, partner, children and siblings.
21a. **How many parents a profile has.** Whoever may act for a profile can tell it already has two parents by birth, even ones they cannot see, because a third is refused. The same is true for naming a child in `parent_of`: a refusal says the child may have another parent, one the caller cannot see, or not be the caller's to name, in the same words for both. This also lets a person a hold is waiting for notice that their child has gained a second recorded parent.
21b. **A change nobody visible could have made.** A viewer who sees the order of siblings change, when none of the people they can see could have changed it, can infer that a child they cannot see exists and has an account.
21c. **A profile on hold is still seen by others.** It is hidden from the person who was not asked, but someone who can see both still sees them as relatives, and the person not asked can now agree or refuse (`my_requests`, `answer_request`), though until they do the profile is seen by others. Refusing instead would give that person away to the one adding.
21d. *Closed for claims.* A hold names only the accounts that exist when the relative is added, but a claim now asks every close relative who has an account when it is made and again after each answer.
21e. **A child with no place.** No place among siblings means none has been set. After a tree is loaded in bulk, that means no year of birth was recorded for that child.
21f. **A direct database connection as a signed-in account** is not something a browser can open. If one were ever handed out, it could read counters that give away more than the rules allow.
21g. **The day someone turns 18.** A child's name is for the family only, and from their 18th birthday for linked families too, as in the app. A linked family that looks every day therefore learns the exact date of birth of anyone who turns 18 with the usual settings. Changing on 1 January of that year would give away only the year. Which do you want?
21h. **A step-parent circle through someone unseen.** Recording a step-parent is refused if it would make a circle among people the caller can see. A circle that runs through someone the caller cannot see is not refused, because refusing would give that person away. Whatever draws the tree must not loop on one.
22. **Rough totals.** A signed-in account can learn roughly how many rows a table holds in all, though nothing about what is in them.

**Added with invitations, requests, admins and removal**

23. **Who may make an invitation.** An admin can invite a profile whose close relatives have no accounts, and then nobody has to agree to the claim. The claimant becomes close family to those relatives and can read their close-family details, which the admin could not read. An admin could use a second account to do this. The stricter choice would be that only someone already close to every such relative can invite, which would stop an admin inviting a cousin or a nephew. Which do you want?
24. **What a claim needs.** Every close relative with an account must accept, except the person who made the invitation, and one refusal ends it. A claim that nobody answers waits until the account gives up. Should the one who made the invitation also have to accept, should one or most be enough, and should a claim run out after some weeks?
25. **What using a code tells the one using it.** An account that uses a code learns whether it was claimed at once, is waiting, or was declined. Someone who makes an invitation and uses it with a second account of their own can learn from this that a relative they cannot see has an account, or that a hold is waiting. The same kind of thing is already true of adding relatives (21 and 21a). The code holder is trusted with the profile's name on purpose.
26. **A third parent.** Adding a parent is refused when a person already has two parents by birth who have not been removed, and so is a third birth link on the table itself. A removed person no longer counts, so a new parent can take their place. `restore_person` refuses, with a plain message, if bringing someone back would give a child three parents by birth, so removing and restoring cannot get round the limit. A new sibling is still linked to a removed parent too, so that restoring returns exactly what was there. The refusal to restore says, to someone who may restore, that a child has two other parents, including ones they cannot see, as item 21a does for adding.
27. **Accounts that are deleted.** If an account is deleted, the profile keeps its admin role and any open requests addressed to it. The role is dropped when someone claims the profile, but until then the family may count a ghost admin, so the last real admin could step down. Requests stay for whoever claims it next, who is then the person who gains the relatives and is asked.
28. **An inviter who stops being allowed.** An invitation keeps working for its seven days if the one who made it steps down as admin or a child turns 18. It stops if they are removed.
29. **Locks before checking.** `make_admin`, `step_down` and `restore_person` lock a row before checking the caller, so an account that knows an id can make others wait a moment. `restore_person` also locks the person's children, in id order after the person, and `add_relative` locks everyone it touches in id order, so the two can collide and abort one transaction, which is safe to retry.
30. **Claims at the same moment.** Two claims on close relatives of each other are ordered by locks, but this has only been tested one after the other, because the test database has one connection.
31. **Removing.** A removed person who had a request waiting is not listed in `my_requests` until restored. Removing an admin who has no account is refused for the last admin of a family the caller belongs to, but not for a family the caller cannot see. Whoever removed someone is not recorded for anyone but the project owner, and anyone who may restore may restore, whoever removed. An admin of one family may remove or restore someone who also belongs to other families.
32. **Changing a marriage by asking is for two accounts only.** Two people already in the tree cannot yet ask to be recorded as a couple (item 8). Making someone an admin needs no agreement from them. Nobody can take the role from another admin.

**Added with the changes thread**

42. **A relative outside the family does not hear of a change.** A change is shown only to members of the family it belongs to. A father who is in the Verma family but not the Sharma family, and whose daughter is a Sharma, sees the daughter's card but not the thread of her changes, though she is in his tree. The alternative is to show a change to anyone who has the subject in their tree; it would also tell linked families about changes that are only for a family. Which do you want?
43. **A person in no family has no thread.** The row needs a family, so changes to someone who belongs to none, such as a husband who never joined his wife's family, are not recorded.
44. **A widened group shows its past.** The rule is applied when someone asks. A person who opens "Contact and social" to their family lets the family see that it was changed on the days it was, though never what it held. Closing it again hides them again.
45. **That a change happened is itself a fact.** Anyone who may read a group learns when it was last changed and by whom, if they may read the name. That is the point of the thread, but someone who reads a phone number can now also tell how fresh it is.
46. **The one who answers is the actor.** A change that happens when someone accepts a request, such as a change to a marriage, is logged with the person who accepted it, not the one who asked.
47. **The first page may be longer than asked.** Changes made in the same millisecond as the last one on a page are returned with it.
48. **Not every change has a kind.** Recording a step-parent, setting the order of siblings and linking a parent are not logged.
49. **Locks.** Each logged write now also takes a shared lock on the subject, actor and family rows, which can wait behind the locks `remove_person`, `restore_person`, `add_relative` and `set_visibility` already take. The worst case is a retryable deadlock, never a wrong answer.

**Added with family blocks**

50. **Writing is by function only.** An admin does not insert or update `family_blocks` directly: the two functions check that the couple is a couple and that the people are in the family and in the caller's tree, which a row rule alone would have to repeat. Is that the right reading of "admins write"?
51. **One block for one anchor.** The tree shows one block for one anchor even if two rows name the same person with different partners; the earliest wins. The server keeps one row per couple, not per anchor, because it does not know which of a couple hangs from the parents.
52. **A title can outlive the block it named.** If a daughter's family stops being a married-out branch (the surnames are made to agree), her row is still there and now makes a block from the couple. An admin can take it away by hand.
53. **A block is not logged.** Making or renaming one adds nothing to the changes thread.
54. **A viewer outside the family sees no title.** A family linked to this one sees the people it may see, but not the family's own titles and blocks.

## The screens for invitations, requests, admins and removing

The app now reads and calls the functions above through `src/lib/family.ts`. Everything they decide the server decides; the app only chooses which buttons to show and how to word what comes back.

- **Invite** is on the profile of someone the viewer looks after. Making an invitation shows the code once, in one place, with Copy and Done, and says it works once and lasts 7 days. The code is held in that one piece of screen. It is not in the address, in storage, in the tree or in any list, and it is gone when Done is pressed or the profile is left. The menu lists invitations without codes, with their state.
- **Enter a code** is on the screen an account sees before it has a profile. It previews the names the server allows (`preview_invitation`), asks "is this you?", and uses the code. It is shown with the code first; "Ask a relative to invite me" opens a short message, in Hindi or English with the account's email, that the person sends from their own device, and "Start my own tree" is the secondary choice. A claim that waits is shown as "waiting for your relatives", with the date it runs out and a way to give up.
- **Requests** are in the menu: what is waiting for the viewer, each worded with how the profile stands to them, who asked where they can see that, and what Accept and Decline each do; and what the viewer sent, with Withdraw.
- **Family admins** lists the members of a family the viewer looks after, with Make admin and Step down. The last admin is told why they cannot step down.
- **Remove** asks first, names the person and says they can be brought back. The menu lists the people the viewer may bring back (`my_removed`). A person may remove themselves; the account is then left with a screen that offers "Bring me back".
- **Group as a family** is on the profile of a person with a partner, for an admin of the family, when the couple has someone with parents to hang from and nothing already groups them. It makes a block called "{surname} family". On an open block, an admin sees a pencil beside the title, to name it for everyone, and to go back to the surname (or remove a made block). Hindi and English both. Folded or open stays in this browser.
- **Last change and the thread** are on the home screen (`src/lib/activity.ts`, `GroveHome.tsx`). "अंतिम बदलाव / Last change, by X" is the first change `my_activity` returns, or "अभी कोई बदलाव दर्ज नहीं / No changes recorded yet". The thread below the trees holds the changes, requests and invitations together, with filters for details, people, couples, admins and requests, and for each tree when the viewer has more than one, and a button for earlier changes. A change says that something changed in words ("Mahesh Sharma’s contact and social changed"), never what. Names come from the tree the server sent, so a locked card stays "a private profile".
- Every refusal is shown in words chosen for the action (`explainAction`). The server's own text is never shown, because it says the same "no" for every reason on purpose.

What the browser is not told, and what that costs (decided: keep it, and add no function that reveals who has an account):

33. **Who has an account.** The browser cannot tell. So the admin list offers every living member who is not already an admin, and the server refuses someone with no account of their own, in words. Invite and Remove are never offered on an admin, who always has an account, but they are offered on any other person the viewer looks after (an admin of their family, or the parent of a child under 18), even one who has since claimed their profile; the server then refuses and the screen says so. A person who added a relative but is no admin and not their parent cannot see Remove, since the browser does not know who added whom.
34. **Who has agreed.** `my_claim` and `my_requests` deliberately say nothing about which relatives were asked. The account waiting sees only that it waits; each relative sees their own question and what they answered.
35. **A removed person's own screen.** An account whose own profile was removed is sent nothing of the tree, itself included, and sees only "Bring me back".
36. **Accepting a claim on a profile the server hid.** The relative is asked "someone wants to join as a profile next to yours" without a name, because the server withheld it. They can only decide by trusting who is asking. Accept and Decline on a request are not confirmed a second time.
37. **Expiry is written by a call that may be refused.** A refused call undoes what it wrote, so a claim past 28 days can stay `waiting` in the table until a call that succeeds (using a code, answering). Nothing depends on the table's word: `my_claim` and `my_requests` mask it, and `redeem_invitation` ends it first. `expire_claims` takes the claim's lock before the request's, and `answer_request` the other way round; they can collide only for a claim crossing day 28 between those two steps, which aborts one transaction that is safe to retry.
38. **Wording of "declined".** A claim or relative ended because the person who added the relative took it back is also `declined`, so the claimant is told "one of your relatives said no". `withdraw_request` and `remove_person` end a stale waiting claim as `declined` or `cancelled`, not `expired`.
39. **The code on screen.** It stays on screen, and on the clipboard once copied, until Done is pressed or the profile is left. If the server makes the invitation but the answer does not arrive, the earlier invitation has already been replaced.
40. **A removed parent with an account.** A new partner named as the parent of a child whose other parent was removed, and who has an account, is on hold for that removed person until they come back and agree, as adding a parent already is.
41. **Time and place of birth are edited with the year.** The row that holds them also holds the day and month, which only someone who sees the year may change. So an admin who sees the birthday but not the year of birth cannot change the time or place either. Splitting the row so they could would let the admin see more than the rule gives them elsewhere; the stricter choice was kept. Which do you want?
