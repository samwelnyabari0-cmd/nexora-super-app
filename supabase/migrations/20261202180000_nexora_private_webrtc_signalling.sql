-- Private Supabase Realtime signalling for one-to-one WebRTC calls.
-- Only the two participants in a live call can publish or receive its SDP/ICE messages.

drop policy if exists "call participants can receive private call signalling" on realtime.messages;
create policy "call participants can receive private call signalling"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and realtime.topic() ~ '^call:[0-9a-f-]{36}$'
  and exists (
    select 1
    from public.call_invites ci
    where ci.id::text = split_part(realtime.topic(), ':', 2)
      and auth.uid() in (ci.caller, ci.callee)
      and ci.status in ('ringing', 'accepted')
  )
);

drop policy if exists "call participants can send private call signalling" on realtime.messages;
create policy "call participants can send private call signalling"
on realtime.messages
for insert
to authenticated
with check (
  extension = 'broadcast'
  and realtime.topic() ~ '^call:[0-9a-f-]{36}$'
  and exists (
    select 1
    from public.call_invites ci
    where ci.id::text = split_part(realtime.topic(), ':', 2)
      and auth.uid() in (ci.caller, ci.callee)
      and ci.status in ('ringing', 'accepted')
  )
);

-- Surface incoming calls in the in-app notification centre as well as push.
create or replace function public.notify_call_invite()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'ringing' then
    insert into public.notifications (recipient_id, actor_id, kind, body)
    values (
      new.callee,
      new.caller,
      'call',
      case when new.kind = 'video' then 'Incoming video call' else 'Incoming voice call' end
    );
  end if;
  return new;
end;
$$;

drop trigger if exists call_invites_in_app_notification on public.call_invites;
create trigger call_invites_in_app_notification
after insert on public.call_invites
for each row
when (new.status = 'ringing')
execute function public.notify_call_invite();

revoke all on function public.notify_call_invite() from public, anon, authenticated;


-- Deliver generic, privacy-preserving push alerts for direct messages.
create or replace function public.dispatch_nexora_message_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  hook_secret text;
begin
  if new.sender_id is null or new.recipient_id is null or new.sender_id = new.recipient_id then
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
$$;

drop trigger if exists direct_messages_push_notify on public.direct_messages;
create trigger direct_messages_push_notify
after insert on public.direct_messages
for each row
when (new.sender_id is not null and new.recipient_id is not null and new.sender_id <> new.recipient_id)
execute function public.dispatch_nexora_message_push();
