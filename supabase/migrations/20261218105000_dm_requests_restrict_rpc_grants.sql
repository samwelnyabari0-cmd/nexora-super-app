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
