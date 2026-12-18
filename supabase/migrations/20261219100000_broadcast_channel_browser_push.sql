-- Opt-in browser push delivery for broadcast channel members.
alter table public.channel_members
  add column if not exists push_enabled boolean not null default false;

create index if not exists channel_members_push_enabled_idx
  on public.channel_members(channel_id, user_id)
  where push_enabled = true and muted = false;

-- Service-role-only idempotency ledger: a channel message can generate one push batch.
create table if not exists public.channel_push_deliveries (
  message_id uuid primary key references public.channel_messages(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.channel_push_deliveries enable row level security;
revoke all on public.channel_push_deliveries from anon, authenticated;
grant all on public.channel_push_deliveries to service_role;
