begin;

select plan(13);

select has_table('public', 'account_health_automated_evaluations',
  'automated evaluation snapshots are stored separately');
select has_table('public', 'account_health_review_queue',
  'moderator exceptions have a dedicated queue');
select has_table('public', 'account_health_evaluation_events',
  'automated evaluation history is recorded');
select has_function('public', 'evaluate_account_health', array['uuid'],
  'server-side evaluator exists');
select has_function('public', 'get_my_account_health', array[]::text[],
  'account status RPC remains available');

select ok(
  not has_table_privilege('authenticated', 'public.account_health_review_queue', 'select'),
  'regular users cannot read the moderator review queue'
);
select ok(
  not has_table_privilege('authenticated', 'public.account_health_automated_evaluations', 'insert'),
  'regular users cannot write automated evaluation results'
);
select ok(
  not has_function_privilege('authenticated', 'public.evaluate_account_health(uuid)', 'execute'),
  'regular users cannot invoke the server-side evaluator'
);

select ok(
  not exists (
    select 1 from pg_constraint
    where conrelid = 'public.account_health_evaluation_events'::regclass
      and contype = 'f'
  ),
  'immutable evaluation history has no cascading account foreign key'
);

select ok(
  position('if not v_contact_verified then' in lower(pg_get_functiondef('public.evaluate_account_health(uuid)'::regprocedure))) = 0,
  'contact confirmation is not a gate for baseline good standing'
);
select ok(
  position('baseline_standing' in pg_get_functiondef('public.evaluate_account_health(uuid)'::regprocedure)) > 0,
  'automated evaluation records the separate baseline standing signal'
);
select ok(
  position('overall_standing' in pg_get_functiondef('public.get_my_account_health()'::regprocedure)) > 0,
  'account status exposes overall standing separately from verification'
);
select ok(
  position('payment_verification_status' in pg_get_functiondef('public.get_my_account_health()'::regprocedure)) > 0,
  'payment verification remains separately gated'
);

select * from finish();
rollback;
