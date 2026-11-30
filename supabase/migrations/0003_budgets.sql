-- Monthly budgets by category.

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete cascade,
  month date not null,
  amount numeric(12, 2) not null check (amount > 0),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (household_id, category_id, month)
);

create index if not exists budgets_household_month_idx
  on public.budgets (household_id, month);

alter table public.budgets enable row level security;

drop policy if exists "budgets_select_member" on public.budgets;
drop policy if exists "budgets_insert_member" on public.budgets;
drop policy if exists "budgets_update_member" on public.budgets;
drop policy if exists "budgets_delete_member" on public.budgets;

create policy "budgets_select_member"
  on public.budgets for select
  using (public.is_household_member(household_id));

create policy "budgets_insert_member"
  on public.budgets for insert
  with check (
    public.is_household_member(household_id)
    and created_by = auth.uid()
  );

create policy "budgets_update_member"
  on public.budgets for update
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));

create policy "budgets_delete_member"
  on public.budgets for delete
  using (public.is_household_member(household_id));
