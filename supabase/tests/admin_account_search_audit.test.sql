begin;

select plan(13);

select has_function(
  'public',
  'search_platform_accounts',
  array['uuid','text','integer','timestamp with time zone','uuid'],
  'indexed account search RPC exists'
);
select ok(
  has_function_privilege('service_role', 'public.search_platform_accounts(uuid,text,integer,timestamp with time zone,uuid)', 'execute'),
  'server service role can invoke the account search RPC'
);
select ok(
  not has_function_privilege('authenticated', 'public.search_platform_accounts(uuid,text,integer,timestamp with time zone,uuid)', 'execute'),
  'ordinary signed-in users cannot invoke the admin account search RPC'
);
select has_index('public', 'profiles', 'profiles_display_name_trgm_idx', 'display-name trigram index exists');
select has_index('public', 'profiles', 'profiles_handle_trgm_idx', 'handle trigram index exists');
select has_trigger('public', 'account_health_audit', 'account_health_audit_immutable', 'moderator audit rows reject update/delete');
select ok(
  not has_table_privilege('service_role', 'public.account_health_audit', 'UPDATE')
  and not has_table_privilege('service_role', 'public.account_health_audit', 'DELETE')
  and not has_table_privilege('service_role', 'public.account_health_audit', 'TRUNCATE'),
  'service role cannot mutate or truncate moderator audit rows'
);
select ok(
  not has_table_privilege('authenticated', 'public.account_health_audit', 'SELECT'),
  'regular users cannot read moderator audit history'
);

select has_function(
  'public',
  'record_account_health_decision',
  array['uuid','text','text','text','uuid'],
  'moderator decision and audit are committed atomically'
);
select ok(
  has_function_privilege('service_role', 'public.record_account_health_decision(uuid,text,text,text,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_account_health_decision(uuid,text,text,text,uuid)', 'execute'),
  'only the server service role can invoke the atomic decision RPC'
);
select has_index('public', 'profiles', 'profiles_display_name_trgm_idx', 'display-name trigram index exists');
select has_index('public', 'profiles', 'profiles_handle_trgm_idx', 'handle trigram index exists');

select ok(
  not exists (
    select 1 from pg_constraint
    where conrelid = 'public.account_health_audit'::regclass
      and contype = 'f'
  ),
  'immutable moderator audit history has no account-deletion foreign keys'
);

select * from finish();
rollback;
