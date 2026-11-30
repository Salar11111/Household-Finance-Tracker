-- households
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid references public.households (id) on delete cascade,
  name text not null,
  type text not null check (type in ('income', 'expense')),
  color text not null default '#4fd1c5',
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  amount numeric(12, 2) not null check (amount > 0),
  category_id uuid references public.categories (id) on delete set null,
  occurred_on date not null default current_date,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists transactions_household_date_idx
  on public.transactions (household_id, occurred_on desc);

create index if not exists household_members_user_idx
  on public.household_members (user_id);

-- helper: is the current user a member of a household?
create or replace function public.is_household_member(household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members
    where household_id = household
      and user_id = auth.uid()
  );
$$;

-- helper: is the current user an owner of a household?
create or replace function public.is_household_owner(household uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members
    where household_id = household
      and user_id = auth.uid()
      and role = 'owner'
  );
$$;

-- create a household and make the caller its owner
create or replace function public.create_household(household_name text)
returns public.households
language plpgsql
security definer
set search_path = public
as $$
declare
  new_household public.households;
begin
  insert into public.households (name, created_by)
  values (household_name, auth.uid())
  returning * into new_household;

  insert into public.household_members (household_id, user_id, role)
  values (new_household.id, auth.uid(), 'owner');

  insert into public.categories (household_id, name, type, color)
  values
    (new_household.id, 'Salary', 'income', '#4fd1c5'),
    (new_household.id, 'Groceries', 'expense', '#f6a58b'),
    (new_household.id, 'Rent', 'expense', '#56b6f6'),
    (new_household.id, 'Transport', 'expense', '#f2778d'),
    (new_household.id, 'Dining out', 'expense', '#b794f4');

  return new_household;
end;
$$;

-- RLS
alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;

create policy "households_select_member"
  on public.households for select
  using (public.is_household_member(id));

create policy "households_insert_creator"
  on public.households for insert
  with check (created_by = auth.uid());

create policy "households_update_owner"
  on public.households for update
  using (public.is_household_owner(id))
  with check (public.is_household_owner(id));

create policy "members_select_same_household"
  on public.household_members for select
  using (public.is_household_member(household_id));

create policy "members_insert_owner"
  on public.household_members for insert
  with check (public.is_household_owner(household_id));

create policy "members_delete_owner_or_self"
  on public.household_members for delete
  using (public.is_household_owner(household_id) or user_id = auth.uid());

create policy "categories_select_member_or_global"
  on public.categories for select
  using (household_id is null or public.is_household_member(household_id));

create policy "categories_insert_member"
  on public.categories for insert
  with check (household_id is not null and public.is_household_member(household_id));

create policy "categories_update_member"
  on public.categories for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "categories_delete_member"
  on public.categories for delete
  using (public.is_household_member(household_id));

create policy "transactions_select_member"
  on public.transactions for select
  using (public.is_household_member(household_id));

create policy "transactions_insert_member"
  on public.transactions for insert
  with check (public.is_household_member(household_id) and user_id = auth.uid());

create policy "transactions_update_member"
  on public.transactions for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "transactions_delete_member"
  on public.transactions for delete
  using (public.is_household_member(household_id));
