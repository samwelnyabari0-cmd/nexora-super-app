create table if not exists public.chrono_projects (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  project jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists chrono_projects_owner_updated_idx
  on public.chrono_projects (owner_id, updated_at desc);

alter table public.chrono_projects enable row level security;
grant select, insert, update, delete on public.chrono_projects to authenticated;

drop policy if exists chrono_projects_select_own on public.chrono_projects;
create policy chrono_projects_select_own on public.chrono_projects
  for select to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists chrono_projects_insert_own on public.chrono_projects;
create policy chrono_projects_insert_own on public.chrono_projects
  for insert to authenticated with check ((select auth.uid()) = owner_id);

drop policy if exists chrono_projects_update_own on public.chrono_projects;
create policy chrono_projects_update_own on public.chrono_projects
  for update to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists chrono_projects_delete_own on public.chrono_projects;
create policy chrono_projects_delete_own on public.chrono_projects
  for delete to authenticated using ((select auth.uid()) = owner_id);

insert into storage.buckets (id, na¶»§q«^