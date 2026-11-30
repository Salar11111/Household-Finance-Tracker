-- Member invitations and role management.

create table if not exists public.household_invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  email text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  invited_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  unique (household_id, email)
);

create index if not exists household_invites_email_idx
  on public.household_invites (lower(email));

create index if not exists household_invites_household_idx
  on public.household_invites (household_id, status);

alter table public.household_invites enable row level security;

create policy "invites_select_household_or_recipient"
  on public.household_invites for select
  using (
    public.is_household_member(household_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

create policy "invites_insert_owner"
  on public.household_invites for insert
  with check (
    public.is_household_owner(household_id)
    and invited_by = auth.uid()
  );

create policy "invites_update_owner_or_recipient"
  on public.household_invites for update
  using (
    public.is_household_owner(household_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  with check (
    public.is_household_owner(household_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

create policy "invites_delete_owner_or_recipient"
  on public.household_invites for delete
  using (
    public.is_household_owner(household_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

-- Owners can change a member's role. An owner cannot remove their own owner role.
create policy "members_update_owner"
  on public.household_members for update
  using (public.is_household_owner(household_id))
  with check (
    public.is_household_owner(household_id)
    and (user_id <> auth.uid() or role = 'owner')
  );

-- List members with their auth email.
create or replace function public.list_household_members(target_household_id uuid)
returns table (
  user_id uuid,
  email text,
  role text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_household_member(target_household_id) then
    raise exception 'Not a household member';
  end if;

  return query
  select
    hm.user_id,
    u.email::text,
    hm.role,
    hm.created_at
  from public.household_members hm
  join auth.users u on u.id = hm.user_id
  where hm.household_id = target_household_id
  order by
    case when hm.role = 'owner' then 0 else 1 end,
    hm.created_at;
end;
$$;

-- Create or refresh an invitation. Only owners may invite.
create or replace function public.create_household_invite(
  target_household_id uuid,
  invite_email text,
  invite_role text default 'member'
)
returns public.household_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  new_invite public.household_invites;
begin
  if not public.is_household_owner(target_household_id) then
    raise exception 'Only household owners can invite members';
  end if;

  if invite_role not in ('owner', 'member') then
    raise exception 'Invalid role';
  end if;

  insert into public.household_invites (
    household_id,
    email,
    role,
    invited_by
  )
  values (
    target_household_id,
    trim(invite_email),
    invite_role,
    auth.uid()
  )
  on conflict (household_id, email) do update
  set
    role = excluded.role,
    status = 'pending',
    invited_by = auth.uid(),
    created_at = now(),
    accepted_at = null
  returning * into new_invite;

  return new_invite;
end;
$$;

-- Accept an invitation and add the current user to the household.
create or replace function public.accept_household_invite(invite_id uuid)
returns public.household_members
language plpgsql
security definer
set search_path = public
as $$
declare
  invite public.household_invites;
  membership public.household_members;
begin
  select *
  into invite
  from public.household_invites
  where id = invite_id
    and status = 'pending';

  if not found then
    raise exception 'Invitation not found or no longer pending';
  end if;

  if lower(invite.email) <> lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'This invitation is for a different email address';
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (invite.household_id, auth.uid(), invite.role)
  on conflict (household_id, user_id) do update
  set role = excluded.role
  returning * into membership;

  update public.household_invites
  set
    status = 'accepted',
    accepted_at = now()
  where id = invite_id;

  return membership;
end;
$$;

-- Decline an invitation addressed to the current user.
create or replace function public.decline_household_invite(invite_id uuid)
returns public.household_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_invite public.household_invites;
begin
  update public.household_invites
  set status = 'declined'
  where id = invite_id
    and status = 'pending'
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  returning * into updated_invite;

  if not found then
    raise exception 'Invitation not found or cannot be declined';
  end if;

  return updated_invite;
end;
$$;

-- Cancel a pending invitation. Only household owners may cancel.
create or replace function public.cancel_household_invite(invite_id uuid)
returns public.household_invites
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_invite public.household_invites;
begin
  update public.household_invites
  set status = 'cancelled'
  where id = invite_id
    and status = 'pending'
    and public.is_household_owner(household_id)
  returning * into updated_invite;

  if not found then
    raise exception 'Invitation not found or cannot be cancelled';
  end if;

  return updated_invite;
end;
$$;

grant execute on function public.list_household_members(uuid) to authenticated;
grant execute on function public.create_household_invite(uuid, text, text) to authenticated;
grant execute on function public.accept_household_invite(uuid) to authenticated;
grant execute on function public.decline_household_invite(uuid) to authenticated;
grant execute on function public.cancel_household_invite(uuid) to authenticated;
