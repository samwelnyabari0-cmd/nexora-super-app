begin;

select plan(8);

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

select * from finish();
rollback;
