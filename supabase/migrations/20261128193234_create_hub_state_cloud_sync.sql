create table if not exists public.hub_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.hub_state enable row level security;

drop policy if exists "Users can read their own hub state" on public.hub_state;
create policy "Users can read their own hub state"
  on public.hub_state for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own hub state" on public.hub_state;
create policy "Users can insert their own hub state"
  on public.hub_state for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own hub state" on public.hub_state;
create policy "Users can update their own hub state"
  on public.hub_state for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

grant select, insert, update on public.hub_state to authenticated;

create or replace function public.set_hub_state_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists hub_state_set_updated_at on public.hub_state;
create trigger hub_state_set_updated_at
  before update on public.hub_state
  for each row execute function public.set_hub_state_updated_at();
