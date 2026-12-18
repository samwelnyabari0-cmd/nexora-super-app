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

