-- Extend account storage reservations to private Story media and Story drafts.
do $migration$
declare
  v_reserve text;
  v_complete text;
begin
  select pg_get_functiondef('public.reserve_account_storage(text,text,text,bigint)'::regprocedure)
    into v_reserve;
  v_reserve := replace(
    v_reserve,
    'if p_bucket_id not in (''post-media'', ''chat-media'', ''academy-videos'', ''academy-resources'') then',
    'if p_bucket_id not in (''post-media'', ''chat-media'', ''academy-videos'', ''academy-resources'', ''story-media'', ''creator-drafts'') then'
  );
  v_reserve := replace(
    v_reserve,
    'when p_bucket_id in (''post-media'', ''academy-videos'', ''academy-resources'')',
    'when p_bucket_id in (''post-media'', ''academy-videos'', ''academy-resources'', ''story-media'', ''creator-drafts'')'
  );
  if position('''story-media''' in v_reserve) = 0 or position('''creator-drafts''' in v_reserve) = 0 then
    raise exception 'Could not safely extend reserve_account_storage bucket allowlist.';
  end if;
  execute v_reserve;

  select pg_get_functiondef('public.complete_account_storage_upload(text,text,text,bigint)'::regprocedure)
    into v_complete;
  v_complete := replace(
    v_complete,
    'p_bucket_id not in (''post-media'', ''chat-media'', ''academy-videos'', ''academy-resources'')',
    'p_bucket_id not in (''post-media'', ''chat-media'', ''academy-videos'', ''academy-resources'', ''story-media'', ''creator-drafts'')'
  );
  if position('''story-media''' in v_complete) = 0 or position('''creator-drafts''' in v_complete) = 0 then
    raise exception 'Could not safely extend complete_account_storage_upload bucket allowlist.';
  end if;
  execute v_complete;
end;
$migration$;
