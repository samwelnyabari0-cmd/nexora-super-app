-- Primary inbox + gated DM requests. Existing conversations are preserved as accepted.
create table if not exists public.dm_conversations (
  id uuid primary key default gen_random_uuid(),
  participant_a uuid not null references public.profiles(id) on delete cascade,
  participant_b uuid not null references public.profiles(id) on delete cascade,
  initiator_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('accepted', 'pending', 'declined', 'hidden')),
  intent text not null default 'dm'
    check (intent in ('dm', 'rates', 'details', 'collab')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  initial_message_sent_at timestamptz,
  request_gate_applied boolean not null default false,
  constraint dm_conversations_ordered_participants check (participant_a < participant_b),
  constraint dm_conversations_unique_pair unique (participant_a, participant_b),
  constraint dm_conversations_initiator_participant check (initiator_id in (participant_a, participant_b))
);

alter table public.dm_conversations
  add column if not exists initial_message_sent_at timestamptz;
alter table public.dm_conversations
  add column if not exists request_gate_applied boolean not null default false;

create index if not exists dm_conversations_incoming_requests_idx
  on public.dm_conversations (participant_b, created_at desc)
  where status = 'pending';

create index if not exists dm_conversations_initiator_status_idx
  on public.dm_conversations (initiator_id, created_at desc, status);

create table if not exists public.dm_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint dm_blocks_not_self check (blocker_id <> blocked_id)
);
alter table public.dm_blocks enable row level security;
revoke all on table public.dm_blocks from anon, authenticated;
drop policy if exists "No direct client access to DM blocks" on public.dm_blocks;
create policy "No direct client access to DM blocks"
  on public.dm_blocks for all to authenticated using (false) with check (false);

alter table public.dm_conversations enable row level security;

drop policy if exists "DM participants can read conversation metadata" on public.dm_conversations;
create policy "DM participants can read conversation metadata"
  on public.dm_conversations for select to authenticated
  using ((select auth.uid()) in (participant_a, participant_b));

revoke all on table public.dm_conversations from anon, authenticated;
grant select on public.dm_conversations to authenticated;

-- Keep request counts and accept/decline state in sync across devices.
do $dm_conversations_pub$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dm_conversations'
  ) then
    alter publication supabase_realtime add table public.dm_conversations;
  end if;
end $dm_conversations_pub$;

-- Keep a permissive UPDATE policy for legitimate participant updates; the restrictive
-- policy below narrows recipients to accepted receipts, while the trigger protects pending content.
drop policy if exists messages_participants_update_allowed on public.direct_messages;
create policy messages_participants_update_allowed
  on public.direct_messages for update to authenticated
  using (
    (select auth.uid()) = sender_id
    or (
      (select auth.uid()) = recipient_id
      and ((expires_at is null) or (expires_at > now()))
      and exists (
        select 1 from public.dm_conversations c
        where c.participant_a = least(direct_messages.sender_id, direct_messages.recipient_id)
          and c.participant_b = greatest(direct_messages.sender_id, direct_messages.recipient_id)
          and c.status = 'accepted'
      )
    )
  )
  with check (
    (select auth.uid()) = sender_id
    or (
      (select auth.uid()) = recipient_id
      and ((expires_at is null) or (expires_at > now()))
      and exists (
        select 1 from public.dm_conversations c
        where c.participant_a = least(direct_messages.sender_id, direct_messages.recipient_id)
          and c.participant_b = greatest(direct_messages.sender_id, direct_messages.recipient_id)
          and c.status = 'accepted'
      )
    )
  );

-- Pending request previews are readable, but recipients cannot create delivery/read receipts
-- until they accept the request.
drop policy if exists messages_recipient_update_receipts on public.direct_messages;
create policy messages_recipient_update_receipts
  on public.direct_messages as restrictive for update to authenticated
  using (
    (select auth.uid()) = sender_id
    or (
      (select auth.uid()) = recipient_id
      and ((expires_at is null) or (expires_at > now()))
      and exists (
        select 1 from public.dm_conversations c
        where c.participant_a = least(direct_messages.sender_id, direct_messages.recipient_id)
          and c.participant_b = greatest(direct_messages.sender_id, direct_messages.recipient_id)
          and c.status = 'accepted'
      )
    )
  )
  with check (
    (select auth.uid()) = sender_id
    or (
      (select auth.uid()) = recipient_id
      and ((expires_at is null) or (expires_at > now()))
      and exists (
        select 1 from public.dm_conversations c
        where c.participant_a = least(direct_messages.sender_id, direct_messages.recipient_id)
          and c.participant_b = greatest(direct_messages.sender_id, direct_messages.recipient_id)
          and c.status = 'accepted'
      )
    )
  );

-- Backfill all pre-existing direct-message pairs as accepted so no current chats disappear.
with pairs as (
  select
    least(sender_id, recipient_id) as participant_a,
    greatest(sender_id, recipient_id) as participant_b,
    (array_agg(sender_id order by created_at, id))[1] as initiator_id,
    min(created_at) as created_at,
    min(created_at) as initial_message_sent_at,
    max(created_at) as updated_at,
    count(distinct sender_id) = 2 as exchanged_both_ways
  from public.direct_messages
  group by least(sender_id, recipient_id), greatest(sender_id, recipient_id)
),
classified as (
  select
    p.*,
    case
      when p.exchanged_both_ways
        or (
          exists (select 1 from public.follows f where f.follower_id = p.initiator_id and f.following_id = r.recipient_id)
          and exists (select 1 from public.follows f where f.follower_id = r.recipient_id and f.following_id = p.initiator_id)
        )
        or (
          coalesce((select settings ->> 'dm_privacy' from public.profiles where id = r.recipient_id), 'followers') = 'followers'
          and exists (select 1 from public.follows f where f.follower_id = p.initiator_id and f.following_id = r.recipient_id)
        )
      then 'accepted'
      else 'pending'
    end as status
  from pairs p
  cross join lateral (
    select case when p.initiator_id = p.participant_a then p.participant_b else p.participant_a end as recipient_id
  ) r
)
insert into public.dm_conversations (
  participant_a, participant_b, initiator_id, status, intent, created_at, updated_at, initial_message_sent_at, request_gate_applied
)
select participant_a, participant_b, initiator_id, status, 'dm', created_at, updated_at, initial_message_sent_at, (status = 'pending')
from classified
on conflict (participant_a, participant_b) do nothing;

-- Remove historical receipts from one-way conversations now classified as requests.
update public.direct_messages m
set delivered_at = null, seen_at = null
where exists (
  select 1 from public.dm_conversations c
  where c.participant_a = least(m.sender_id, m.recipient_id)
    and c.participant_b = greatest(m.sender_id, m.recipient_id)
    and c.status = 'pending'
);

create or replace function public.enforce_dm_request_gate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_a uuid;
  v_b uuid;
  v_conversation public.dm_conversations%rowtype;
  v_existing_count integer;
  v_dm_privacy text;
  v_trusted boolean := false;
  v_now timestamptz := now();
begin
  if auth.uid() is null or auth.uid() <> new.sender_id then
    raise exception 'You can only send messages from your own account.';
  end if;

  if new.sender_id = new.recipient_id then
    raise exception 'You cannot message your own account.';
  end if;

  if exists (
    select 1 from public.dm_blocks b
    where (b.blocker_id = new.sender_id and b.blocked_id = new.recipient_id)
       or (b.blocker_id = new.recipient_id and b.blocked_id = new.sender_id)
  ) then
    raise exception 'Messaging is unavailable for this account pair.';
  end if;

  v_a := least(new.sender_id, new.recipient_id);
  v_b := greatest(new.sender_id, new.recipient_id);

  select coalesce(settings ->> 'dm_privacy', 'followers')
    into v_dm_privacy
  from public.profiles
  where id = new.recipient_id;

  if v_dm_privacy = 'off' and not exists (
    select 1 from public.dm_conversations c
    where c.participant_a = v_a and c.participant_b = v_b and c.status = 'accepted'
  ) then
    raise exception 'This account is not accepting new direct messages.';
  end if;

  -- The recipient may choose to accept messages from followers; otherwise mutual follows
  -- are trusted automatically. Untrusted senders enter the request gate.
  select
    (v_dm_privacy = 'everyone')
    or (
      v_dm_privacy = 'followers'
      and exists (
        select 1 from public.follows f
        where f.follower_id = new.sender_id and f.following_id = new.recipient_id
      )
    )
    or (
      v_dm_privacy = 'mutuals'
      and exists (
        select 1 from public.follows f
        where f.follower_id = new.sender_id and f.following_id = new.recipient_id
      )
      and exists (
        select 1 from public.follows f
        where f.follower_id = new.recipient_id and f.following_id = new.sender_id
      )
    )
    into v_trusted;

  insert into public.dm_conversations (
    participant_a, participant_b, initiator_id, status, intent, request_gate_applied
  )
  values (
    v_a, v_b, new.sender_id,
    case when v_trusted then 'accepted' else 'pending' end,
    'dm',
    not v_trusted
  )
  on conflict (participant_a, participant_b) do nothing;

  select * into v_conversation
  from public.dm_conversations
  where participant_a = v_a and participant_b = v_b
  for update;

  if v_conversation.status = 'accepted' then
    update public.dm_conversations
      set updated_at = v_now
      where id = v_conversation.id;
    return new;
  end if;

  if v_conversation.status <> 'pending' then
    raise exception 'This message request is closed. The recipient must start a new conversation.';
  end if;

  if v_conversation.initiator_id <> new.sender_id then
    raise exception 'Accept this message request before replying.';
  end if;

  select count(*) into v_existing_count
  from public.direct_messages
  where least(sender_id, recipient_id) = v_a
    and greatest(sender_id, recipient_id) = v_b;

  if v_conversation.initial_message_sent_at is not null or v_existing_count >= 1 then
    raise exception 'Only one message is allowed until the recipient accepts your request.';
  end if;

  if coalesce(new.media_path, '') <> ''
    or new.media_type is not null
    or new.location_latitude is not null
    or new.location_longitude is not null
    or new.location_session_id is not null
    or new.shared_content_id is not null
    or char_length(trim(coalesce(new.body, ''))) > 500
    or new.body ~* '(https?://|www[.])'
  then
    raise exception 'Message requests are text-only, up to 500 characters, and cannot contain links.';
  end if;

  -- Serialize per-sender request creation so concurrent tabs cannot exceed the hourly cap.
  perform pg_advisory_xact_lock(hashtextextended(new.sender_id::text, 0));

  if (
    select count(*)
    from public.dm_conversations c
    where c.initiator_id = new.sender_id
      and c.request_gate_applied
      and c.created_at > v_now - interval '1 hour'
      and c.id <> v_conversation.id
  ) >= 5 then
    raise exception 'You have reached the hourly limit for new message requests. Try again later.';
  end if;

  update public.dm_conversations
    set initial_message_sent_at = v_now, updated_at = v_now
    where id = v_conversation.id;

  return new;
end;
$$;

drop trigger if exists direct_messages_enforce_dm_request_gate on public.direct_messages;
create trigger direct_messages_enforce_dm_request_gate
before insert on public.direct_messages
for each row execute function public.enforce_dm_request_gate();

-- Keep message participants immutable; recipients may update only delivery/read receipts.
create or replace function public.guard_direct_message_updates()
returns trigger
language plpgsql
set search_path = pg_catalog
as $dm_guard$
begin
  if new.sender_id is distinct from old.sender_id
    or new.recipient_id is distinct from old.recipient_id then
    raise exception 'Direct message participants cannot be changed.';
  end if;

  if auth.uid() = old.sender_id and exists (
    select 1 from public.dm_conversations c
    where c.participant_a = least(old.sender_id, old.recipient_id)
      and c.participant_b = greatest(old.sender_id, old.recipient_id)
      and c.status = 'pending'
  ) and (to_jsonb(new) - 'deleted_at') is distinct from (to_jsonb(old) - 'deleted_at') then
    raise exception 'You cannot edit a message request until the recipient accepts it.';
  end if;

  if auth.uid() = old.recipient_id
    and (to_jsonb(new) - 'delivered_at' - 'seen_at')
      is distinct from (to_jsonb(old) - 'delivered_at' - 'seen_at') then
    raise exception 'Recipients can only update delivery and read receipts.';
  end if;

  return new;
end;
$dm_guard$;

drop trigger if exists direct_messages_guard_participants_and_receipts on public.direct_messages;
create trigger direct_messages_guard_participants_and_receipts
before update on public.direct_messages
for each row execute function public.guard_direct_message_updates();

-- Do not send push or in-app notifications for pending request previews.
create or replace function public.dispatch_nexora_message_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  hook_secret text;
begin
  if new.sender_id is null or new.recipient_id is null or new.sender_id = new.recipient_id then
    return new;
  end if;

  if not exists (
    select 1 from public.dm_conversations c
    where c.participant_a = least(new.sender_id, new.recipient_id)
      and c.participant_b = greatest(new.sender_id, new.recipient_id)
      and c.status = 'accepted'
  ) then
    return new;
  end if;

  select decrypted_secret into hook_secret
  from vault.decrypted_secrets
  where name = 'nexora_call_push_webhook_secret'
  limit 1;

  if hook_secret is null then
    raise warning 'NEXORA message push webhook secret is not configured';
    return new;
  end if;

  perform net.http_post(
    url := 'https://samwelnyabari0-cmd-nexora-super-app.vercel.app/api/message-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-nexora-call-secret', hook_secret
    ),
    body := jsonb_build_object(
      'messageId', new.id,
      'senderId', new.sender_id,
      'recipientId', new.recipient_id
    ),
    timeout_milliseconds := 10000
  );
  return new;
end;
$function$;

create or replace function public.notify_direct_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.sender_id is not null
    and new.recipient_id is not null
    and new.sender_id <> new.recipient_id
    and exists (
      select 1 from public.dm_conversations c
      where c.participant_a = least(new.sender_id, new.recipient_id)
        and c.participant_b = greatest(new.sender_id, new.recipient_id)
        and c.status = 'accepted'
    )
  then
    insert into public.notifications (recipient_id, actor_id, kind, body)
    values (new.recipient_id, new.sender_id, 'message', 'sent you a message');
  end if;
  return new;
end;
$function$;

create or replace function public.start_dm_conversation(
  p_recipient_id uuid,
  p_intent text default 'dm'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_id uuid := auth.uid();
  v_a uuid;
  v_b uuid;
  v_dm_privacy text;
  v_trusted boolean := false;
  v_conversation_id uuid;
begin
  if v_sender_id is null then raise exception 'Sign in to send a message.'; end if;
  if p_recipient_id is null or p_recipient_id = v_sender_id then
    raise exception 'Choose another account to message.';
  end if;
  if p_intent is null or p_intent not in ('dm', 'rates', 'details', 'collab') then
    raise exception 'Unsupported message intent.';
  end if;

  v_a := least(v_sender_id, p_recipient_id);
  v_b := greatest(v_sender_id, p_recipient_id);

  if exists (
    select 1 from public.dm_blocks b
    where (b.blocker_id = v_sender_id and b.blocked_id = p_recipient_id)
       or (b.blocker_id = p_recipient_id and b.blocked_id = v_sender_id)
  ) then
    raise exception 'Messaging is unavailable for this account pair.';
  end if;

  select coalesce(settings ->> 'dm_privacy', 'followers')
    into v_dm_privacy from public.profiles where id = p_recipient_id;
  if v_dm_privacy = 'off' and not exists (
    select 1 from public.dm_conversations c
    where c.participant_a = v_a and c.participant_b = v_b and c.status = 'accepted'
  ) then raise exception 'This account is not accepting new direct messages.'; end if;

  select
    v_dm_privacy = 'everyone'
    or (v_dm_privacy = 'followers' and exists (
      select 1 from public.follows f
      where f.follower_id = v_sender_id and f.following_id = p_recipient_id
    ))
    or (v_dm_privacy = 'mutuals' and exists (
      select 1 from public.follows f
      where f.follower_id = v_sender_id and f.following_id = p_recipient_id
    ) and exists (
      select 1 from public.follows f
      where f.follower_id = p_recipient_id and f.following_id = v_sender_id
    ))
    into v_trusted;

  select id into v_conversation_id
  from public.dm_conversations
  where participant_a = v_a and participant_b = v_b;

  if v_conversation_id is not null then return v_conversation_id; end if;

  if not v_trusted then
    -- The same transaction lock is also taken by the insert trigger.
    perform pg_advisory_xact_lock(hashtextextended(v_sender_id::text, 0));
  end if;

  if not v_trusted and (
    select count(*) from public.dm_conversations c
    where c.initiator_id = v_sender_id and c.request_gate_applied
      and c.created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception 'You have reached the hourly limit for new message requests. Try again later.';
  end if;

  insert into public.dm_conversations (
    participant_a, participant_b, initiator_id, status, intent, request_gate_applied
  ) values (
    v_a, v_b, v_sender_id, case when v_trusted then 'accepted' else 'pending' end, p_intent, not v_trusted
  )
  on conflict (participant_a, participant_b) do nothing
  returning id into v_conversation_id;

  if v_conversation_id is null then
    select id into v_conversation_id from public.dm_conversations
    where participant_a = v_a and participant_b = v_b;
  end if;
  return v_conversation_id;
end;
$$;

revoke all on function public.start_dm_conversation(uuid, text) from public, anon, authenticated;
grant execute on function public.start_dm_conversation(uuid, text) to authenticated;

create or replace function public.cancel_empty_dm_request(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sender_id uuid := auth.uid();
begin
  if v_sender_id is null then raise exception 'Sign in to manage your message request.'; end if;
  delete from public.dm_conversations c
  where c.id = p_conversation_id
    and c.initiator_id = v_sender_id
    and c.status = 'pending'
    and not exists (
      select 1 from public.direct_messages m
      where least(m.sender_id, m.recipient_id) = c.participant_a
        and greatest(m.sender_id, m.recipient_id) = c.participant_b
    );
end;
$$;

revoke all on function public.cancel_empty_dm_request(uuid) from public, anon, authenticated;
grant execute on function public.cancel_empty_dm_request(uuid) to authenticated;

-- Structured creator inquiries are kept separate from normal direct-message threads.
create table if not exists public.creator_inquiries (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  intent text not null check (intent in ('rates', 'details', 'collab')),
  scope text not null check (char_length(trim(scope)) between 2 and 300),
  budget text not null default '' check (char_length(budget) <= 160),
  timeline text not null check (char_length(trim(timeline)) between 2 and 160),
  notes text not null default '' check (char_length(notes) <= 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creator_inquiries_not_self check (sender_id <> recipient_id)
);

create index if not exists creator_inquiries_recipient_pending_idx
  on public.creator_inquiries (recipient_id, created_at desc)
  where status = 'pending';
create index if not exists creator_inquiries_sender_pending_idx
  on public.creator_inquiries (sender_id, created_at desc)
  where status = 'pending';

alter table public.creator_inquiries enable row level security;
drop policy if exists "Inquiry participants can read their inquiries" on public.creator_inquiries;
create policy "Inquiry participants can read their inquiries"
  on public.creator_inquiries for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
revoke all on table public.creator_inquiries from anon, authenticated;
grant select on public.creator_inquiries to authenticated;

do $creator_inquiries_pub$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'creator_inquiries'
  ) then
    alter publication supabase_realtime add table public.creator_inquiries;
  end if;
end $creator_inquiries_pub$;

create or replace function public.submit_creator_inquiry(
  p_recipient_id uuid,
  p_intent text,
  p_scope text,
  p_budget text default '',
  p_timeline text default '',
  p_notes text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $submit_inquiry$
declare
  v_sender_id uuid := auth.uid();
  v_id uuid;
  v_privacy text;
  v_declined_count integer := 0;
  v_initial_status text := 'pending';
begin
  if v_sender_id is null then raise exception 'Sign in to send an inquiry.'; end if;
  if p_recipient_id is null or p_recipient_id = v_sender_id then raise exception 'Choose another account.'; end if;
  if p_intent is null or p_intent not in ('rates', 'details', 'collab') then raise exception 'Unsupported inquiry type.'; end if;
  if p_scope is null or char_length(trim(p_scope)) not between 2 and 300 then raise exception 'Describe the deliverable or scope (2–300 characters).'; end if;
  if char_length(coalesce(p_budget, '')) > 160 or char_length(coalesce(p_timeline, '')) not between 2 and 160 or char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'Check the budget, timeline and additional details.';
  end if;

  if exists (
    select 1 from public.dm_blocks b
    where (b.blocker_id = v_sender_id and b.blocked_id = p_recipient_id)
       or (b.blocker_id = p_recipient_id and b.blocked_id = v_sender_id)
  ) then raise exception 'Messaging is unavailable for this account pair.'; end if;

  select coalesce(settings ->> 'dm_privacy', 'followers') into v_privacy
  from public.profiles where id = p_recipient_id;
  if not found then raise exception 'This creator could not be found.'; end if;
  if v_privacy = 'off' then raise exception 'This account is not accepting messages or inquiries.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_sender_id::text, 0));

  select count(*) into v_declined_count
  from public.creator_inquiries i
  where i.sender_id = v_sender_id and i.recipient_id = p_recipient_id
    and i.status in ('declined', 'hidden');
  if v_declined_count >= 2 then v_initial_status := 'hidden'; end if;

  if (
    select count(*) from public.creator_inquiries i
    where i.sender_id = v_sender_id
      and i.created_at > now() - interval '1 hour'
  ) >= 5 then raise exception 'You have reached the hourly limit for new inquiries. Try again later.'; end if;

  insert into public.creator_inquiries (sender_id, recipient_id, intent, scope, budget, timeline, notes, status)
  values (v_sender_id, p_recipient_id, p_intent, trim(p_scope), coalesce(trim(p_budget), ''), trim(p_timeline), coalesce(trim(p_notes), ''), v_initial_status)
  returning id into v_id;
  return v_id;
end;
$submit_inquiry$;

revoke all on function public.submit_creator_inquiry(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_creator_inquiry(uuid, text, text, text, text, text) to authenticated;

create or replace function public.respond_to_creator_inquiry(
  p_inquiry_id uuid,
  p_action text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $respond_inquiry$
declare
  v_inquiry public.creator_inquiries%rowtype;
  v_next text;
  v_a uuid;
  v_b uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to manage inquiries.'; end if;
  if p_action is null or p_action not in ('accept', 'decline', 'hide', 'block') then raise exception 'Unsupported inquiry action.'; end if;

  select * into v_inquiry
  from public.creator_inquiries
  where id = p_inquiry_id and recipient_id = auth.uid()
  for update;
  if not found then raise exception 'Inquiry not found.'; end if;
  if v_inquiry.status <> 'pending' then raise exception 'This inquiry has already been handled.'; end if;

  if p_action = 'block' then
    insert into public.dm_blocks (blocker_id, blocked_id)
    values (auth.uid(), v_inquiry.sender_id)
    on conflict (blocker_id, blocked_id) do nothing;

    update public.dm_conversations
      set status = 'hidden', updated_at = now()
      where participant_a = least(auth.uid(), v_inquiry.sender_id)
        and participant_b = greatest(auth.uid(), v_inquiry.sender_id);
  end if;

  v_next := case p_action when 'accept' then 'accepted' when 'decline' then 'declined' else 'hidden' end;
  update public.creator_inquiries set status = v_next, updated_at = now() where id = p_inquiry_id;

  if p_action = 'accept' then
    v_a := least(v_inquiry.sender_id, v_inquiry.recipient_id);
    v_b := greatest(v_inquiry.sender_id, v_inquiry.recipient_id);
    insert into public.dm_conversations (participant_a, participant_b, initiator_id, status, intent)
    values (v_a, v_b, v_inquiry.sender_id, 'accepted', 'dm')
    on conflict (participant_a, participant_b)
    do update set status = 'accepted', updated_at = now();

    insert into public.direct_messages (sender_id, recipient_id, body)
    values (auth.uid(), v_inquiry.sender_id, 'I accepted your inquiry. We can chat here.');
  end if;

  return v_next;
end;
$respond_inquiry$;

revoke all on function public.respond_to_creator_inquiry(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_to_creator_inquiry(uuid, text) to authenticated;

create or replace function public.respond_to_dm_request(
  p_conversation_id uuid,
  p_action text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conversation public.dm_conversations%rowtype;
  v_next_status text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to manage message requests.';
  end if;

  if p_action is null or p_action not in ('accept', 'decline', 'hide', 'block') then
    raise exception 'Unsupported message request action.';
  end if;

  select * into v_conversation
  from public.dm_conversations
  where id = p_conversation_id
    and auth.uid() in (participant_a, participant_b)
  for update;

  if not found then
    raise exception 'Message request not found.';
  end if;

  if v_conversation.initiator_id = auth.uid() then
    raise exception 'Only the recipient can respond to this message request.';
  end if;

  if v_conversation.status <> 'pending' then
    raise exception 'This message request has already been handled.';
  end if;

  if p_action = 'block' then
    insert into public.dm_blocks (blocker_id, blocked_id)
    values (auth.uid(), v_conversation.initiator_id)
    on conflict (blocker_id, blocked_id) do nothing;
  end if;

  v_next_status := case p_action
    when 'accept' then 'accepted'
    when 'decline' then 'declined'
    else 'hidden'
  end;

  update public.dm_conversations
    set status = v_next_status, updated_at = now()
    where id = p_conversation_id;

  return v_next_status;
end;
$$;

revoke all on function public.respond_to_dm_request(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_to_dm_request(uuid, text) to authenticated;

revoke all on function public.enforce_dm_request_gate() from public, anon, authenticated;
