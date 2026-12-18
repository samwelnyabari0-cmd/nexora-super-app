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


-- Restrict direct client table access; only participant SELECT is exposed.
revoke all on table public.dm_blocks from anon, authenticated;
drop policy if exists "No direct client access to DM blocks" on public.dm_blocks;
create policy "No direct client access to DM blocks"
  on public.dm_blocks for all to authenticated using (false) with check (false);

revoke all on table public.dm_conversations from anon, authenticated;
grant select on table public.dm_conversations to authenticated;

revoke all on table public.creator_inquiries from anon, authenticated;
grant select on table public.creator_inquiries to authenticated;

revoke all on function public.start_dm_conversation(uuid, text) from public, anon, authenticated;
grant execute on function public.start_dm_conversation(uuid, text) to authenticated;
revoke all on function public.cancel_empty_dm_request(uuid) from public, anon, authenticated;
grant execute on function public.cancel_empty_dm_request(uuid) to authenticated;
revoke all on function public.submit_creator_inquiry(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_creator_inquiry(uuid, text, text, text, text, text) to authenticated;
revoke all on function public.respond_to_creator_inquiry(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_to_creator_inquiry(uuid, text) to authenticated;
revoke all on function public.respond_to_dm_request(uuid, text) from public, anon, authenticated;
grant execute on function public.respond_to_dm_request(uuid, text) to authenticated;
