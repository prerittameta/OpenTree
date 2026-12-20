-- Open Tree: whoever may edit a person's name may also record that they have passed away.
--
-- Until now the update rule on person_identity took a change to deceased or death_date only from
-- someone who could also see the person's age and blood group, because marking a person as passed
-- away makes those two default to the whole family. A relative who was added and later had to be
-- marked as passed away was often refused, because an admin of the family does not always see the
-- age of a living relative.
--
-- From here the rule for deceased and death_date is the same as for the name: private.can_write
-- (the account may edit the profile and can see its name and photo). The function keeps its name
-- and arguments so the policy and the grants stay as they are.
--
-- What this changes: someone who looks after a profile can mark a living relative as passed away
-- and so, when that profile has not chosen a level for "Age and blood group", open that group to
-- the family. A level the profile has chosen is never changed by this.

create or replace function private.can_write_identity(p_person uuid, p_passed boolean) returns boolean
  language sql stable security definer set search_path = ''
as $$
  select private.can_write(p_person, 'identity');
$$;
