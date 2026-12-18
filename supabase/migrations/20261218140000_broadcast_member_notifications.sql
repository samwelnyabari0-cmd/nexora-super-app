-- Broadcast channel member preferences, read tracking and in-app update alerts.
alter table public.channel_members
  add column if not exists muted boolean not null default false,
  add column if not exists last_read_at timestamptz not null default now();

alter table public.notifications
  add column if not exists channel_id uuid references public.channels(id) on delete cascade;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind = any (array['follow','follow_request','like','save','comment','share','mention','message','system','channel_update']::text[]));

create index if not exists channel_members_user_channel_idx on public.channel_members(user_id, channel_id);
create index if not exists channel_messages_channel_created_idx on public.channel_messages(channel_id, created_at desc);
create index if not exists notifications_channel_recipient_created_idx on public.notifications(recipient_id, channel_id, created_at desc) where channel_id is not null;

create or replace function public.mark_channel_read(p_channel_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.channel_members set last_read_at = now()
   where channel_id = p_channel_id and user_id = auth.uid();
  if not found and not exists (select 1 from public.channels where id = p_channel_id and owner_id = auth.uid()) then
    raise exception 'Channel membership required';
  end if;
  update public.notifications set read_at = coalesce(read_at, now())
   where recipient_id = auth.uid() and channel_id = p_channel_id and kind = 'channel_update' and read_at is null;
end;
$$;
revoke all on function public.mark_channel_read(uuid) from public;
grant execute on function public.mark_channel_read(uuid) to authenticated;

create or replace function public.notify_channel_members_of_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_channel_name text; v_preview text;
begin
  select name into v_channel_name from public.channels where id = new.channel_id;
  v_preview := left(coalesce(nullif(trim(new.body), ''), 'New channel update'), 180);
  insert into public.notifications (recipient_id, actor_id, kind, body, channel_id)
  select recipients.user_id, new.sender_id, 'channel_update',
    'New update in ' || coalesce(v_channel_name, 'a broadcast channel') || ': ' || v_preview, new.channel_id
  from (
    select cm.user_id from public.channel_members cm
     where cm.channel_id = new.channel_id and cm.user_id <> new.sender_id and cm.muted = false
    union
    select c.owner_id from public.channels c where c.id = new.channel_id and c.owner_id <> new.sender_id
  ) recipients;
  return new;
end;
$$;
drop trigger if exists channel_message_notify_members on public.channel_messages;
create trigger channel_message_notify_members after insert on public.channel_messages
for each row execute function public.notify_channel_members_of_update();
