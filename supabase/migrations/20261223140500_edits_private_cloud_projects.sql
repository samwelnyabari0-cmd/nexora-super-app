-- Private cloud-backed NEXORA Edits projects.
create table if not exists public.edits_projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_data jsonb not null default '{}'::jsonb,
  media_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint edits_projects_user_id_id_unique unique (user_id, id)
);

create index if not exists edits_projects_user_updated_idx
  on public.edits_projects (user_id, updated_at desc);

alter table public.edits_projects enable row level security;
grant select, insert, update, delete on public.edits_projects to authenticated;

drop policy if exists edits_projects_select_own on public.edits_projects;
create policy edits_projects_select_own on public.edits_projects
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists edits_projects_insert_own on public.edits_projects;
create policy edits_projects_insert_own on public.edits_projects
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists edits_projects_update_own on public.edits_projects;
create policy edits_projects_update_own on public.edits_projects
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists edits_projects_delete_own on public.edits_projects;
create policy edits_projects_delete_own on public.edits_projects
  for delete to authenticated using ((select auth.uid()) = user_id);
