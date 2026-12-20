-- Per-user inbox organization. Conversation data remains in the existing DM/group tables.
create table if not exists public.message_conversation_preferences (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  conversation_kind text not null check (conversation_kind in ('direct', 'group')),
  conversation_id uuid not null,
  pinned boolean not null default false,
  muted boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, conversation_kind, conversation_id)
);

create index if not exists idx_message_conversation_preferences_owner
  on public.message_conversation_preferences(owner_id, archived, pinned, updated_at desc);

alter table public.message_conversation_preferences enable row level security;

drop policy if exists "Users read their own conversation preferences" on public.message_conversation_preferences;
create policy "Users read their own conversation preferences"
  on public.message_conversation_preferences for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists "Users create their own conversation preferences" on public.message_conversation_preferences;
create policy "Users create their own conversation preferences"
  on public.message_conversation_preferences for insert to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users update their own conversation preferences" on public.message_conversation_preferences;
create policy "Users update their own conversation preferences"
  on public.message_conversation_preferences for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users delete their own conversation preferences" on public.message_conversation_preferences;
create policy "Users delete their own conversation preferences"
  on public.message_conversation_preferences for delete to authenticated
  using (owner_id = (select auth.uid()));

grant select, insert, update, delete on public.message_conversation_preferences to authenticated;
