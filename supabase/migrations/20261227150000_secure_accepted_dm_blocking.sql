-- Secure block/unblock controls for an already accepted direct-message conversation.
-- DM blocks remain private; clients can only read the relationship status through this RPC.

create or replace function public.get_dm_block_status(p_other_user_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Sign in to check messaging privacy.'; end if;
  if p_other_user_id is null or p_other_user_id = v_me then raise exception 'Invalid account.'; end if;

  if exists (
    select 1 from public.dm_blocks
    where blocker_id = v_me and blocked_id = p_other_user_id
  ) then return 'blocked_by_me'; end if;

  if exists (
    select 1 from public.dm_blocks
    where blocker_id = p_other_user_id and blocked_id = v_me
  ) then return 'blocked_you'; end if;

  return 'none';
end;
$$;

create or replace function public.block_dm_contact(p_other_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_a uuid;
  v_b uuid;
begin
  if v_me is null then raise exception 'Sign in to block this account.'; end if;
  if p_other_user_id is null or p_other_user_id = v_me then raise exception 'Invalid account.'; end if;

  v_a := least(v_me, p_other_user_id);
  v_b := greatest(v_me, p_other_user_id);
  perform pg_advisory_xact_lock(hashtextextended(v_a::text || ':' || v_b::text, 0));

  if not exists (
    select 1 from public.dm_conversations
    where participant_a = v_a and participant_b = v_b
  ) then
    raise exception 'Conversation not found.';
  end if;

  insert into public.dm_blocks (blocker_id, blocked_id)
  values (v_me, p_other_user_id)
  on conflict (blocker_id, blocked_id) do nothing;

  update public.dm_conversations
  set status = 'hidden', updated_at = now()
  where participant_a = v_a and participant_b = v_b;

  update public.creator_inquiries
  set status = 'hidden', updated_at = now()
  where status = 'pending'
    and ((sender_id = v_me and recipient_id = p_other_user_id)
      or (sender_id = p_other_user_id and recipient_id = v_me));

  return true;
end;
$$;

create or replace function public.unblock_dm_contact(p_other_user_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_me uuid := auth.uid();
  v_removed integer;
begin
  if v_me is null then raise exception 'Sign in to unblock this account.'; end if;
  if p_other_user_id is null or p_other_user_id = v_me then raise exception 'Invalid account.'; end if;

  delete from public.dm_blocks
  where blocker_id = v_me and blocked_id = p_other_user_id;

  get diagnostics v_removed = row_count;
  return v_removed > 0;
end;
$$;

revoke all on function public.get_dm_block_status(uuid) from public, anon, authenticated;
revoke all on function public.block_dm_contact(uuid) from public, anon, authenticated;
revoke all on function public.unblock_dm_contact(uuid) from public, anon, authenticated;
grant execute on function public.get_dm_block_status(uuid) to authenticated;
grant execute on function public.block_dm_contact(uuid) to authenticated;
grant execute on function public.unblock_dm_contact(uuid) to authenticated;
