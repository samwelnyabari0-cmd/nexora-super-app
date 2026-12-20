create table if not exists public.message_stars (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.direct_messages(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint message_stars_user_message_key unique (user_id, message_id)
);

alter table public.message_stars enable row level security;

create policy "Users can read their own starred messages"
  on public.message_stars for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can star messages they can access"
  on public.message_stars for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.direct_messages dm
      where dm.id = message_id
        and ((select auth.uid()) = dm.sender_id or (select auth.uid()) = dm.recipient_id)
    )
  );

create policy "Users can unstar their own messages"
  on public.message_stars for delete
  to authenticated
  using ((select auth.uid()) = user_id);

grant select, insert, delete on public.message_stars to authenticated;
