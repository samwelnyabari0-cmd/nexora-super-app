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
