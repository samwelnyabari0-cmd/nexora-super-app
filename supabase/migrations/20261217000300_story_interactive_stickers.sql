-- Interactive Story polls, questions and quizzes with server-validated responses.
create table if not exists public.story_interactive_stickers (
  id uuid primary key default gen_random_uuid(),
  story_id uuid not null references public.stories(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  sticker_type text not null check (sticker_type in ('poll','question','quiz')),
  prompt text not null check (char_length(trim(prompt)) between 1 and 240),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint story_sticker_options_count check (
    (sticker_type = 'question' and jsonb_array_length(options) = 0)
    or (sticker_type in ('poll','quiz') and jsonb_array_length(options) between 2 and 4)
  )
);
create index if not exists story_interactive_stickers_story_idx
  on public.story_interactive_stickers(story_id, created_at);

create table if not exists public.story_quiz_answers (
  sticker_id uuid primary key references public.story_interactive_stickers(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  correct_option_index integer not null check (correct_option_index between 0 and 3)
);

create table if not exists public.story_sticker_responses (
  id uuid primary key default gen_random_uuid(),
  sticker_id uuid not null references public.story_interactive_stickers(id) on delete cascade,
  responder_id uuid not null references public.profiles(id) on delete cascade,
  selected_option_index integer,
  answer_text text,
  is_correct boolean,
  created_at timestamptz not null default now(),
  unique (sticker_id, responder_id),
  constraint story_sticker_response_shape check (
    (selected_option_index is not null and answer_text is null)
    or (selected_option_index is null and answer_text is not null)
  ),
  constraint story_sticker_answer_length check (answer_text is null or char_length(trim(answer_text)) between 1 and 1000)
);

alter table public.story_interactive_stickers enable row level security;
alter table public.story_quiz_answers enable row level security;
alter table public.story_sticker_responses enable row level security;
grant select on public.story_interactive_stickers to authenticated;
grant select on public.story_quiz_answers to authenticated;
grant select on public.story_sticker_responses to authenticated;

drop policy if exists story_interactive_stickers_read_visible on public.story_interactive_stickers;
create policy story_interactive_stickers_read_visible on public.story_interactive_stickers
  for select to authenticated
  using (owner_id = (select auth.uid()) or public.can_view_story(story_id, (select auth.uid())));

drop policy if exists story_quiz_answers_read_owner on public.story_quiz_answers;
create policy story_quiz_answers_read_owner on public.story_quiz_answers
  for select to authenticated
  using (owner_id = (select auth.uid()));

drop policy if exists story_sticker_responses_read_participants on public.story_sticker_responses;
create policy story_sticker_responses_read_participants on public.story_sticker_responses
  for select to authenticated
  using (
    responder_id = (select auth.uid())
    or exists (
      select 1 from public.story_interactive_stickers s
      where s.id = sticker_id and s.owner_id = (select auth.uid())
    )
  );

create or replace function public.create_story_interactive_sticker(
  p_story_id uuid,
  p_sticker_type text,
  p_prompt text,
  p_options jsonb default '[]'::jsonb,
  p_correct_option_index integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $create_story_sticker$
declare
  v_owner_id uuid;
  v_sticker_id uuid;
  v_options jsonb := coalesce(p_options, '[]'::jsonb);
begin
  if auth.uid() is null then raise exception 'Sign in to add a Story sticker.'; end if;
  select user_id into v_owner_id from public.stories
  where id = p_story_id and expires_at > now();
  if v_owner_id is null or v_owner_id <> auth.uid() then
    raise exception 'Only the Story owner can add interactive stickers.';
  end if;
  if p_sticker_type not in ('poll','question','quiz') then raise exception 'Unsupported sticker type.'; end if;
  if char_length(trim(coalesce(p_prompt, ''))) not between 1 and 240 then raise exception 'Sticker prompt must be 1–240 characters.'; end if;
  if jsonb_typeof(v_options) <> 'array' then raise exception 'Sticker options must be a list.'; end if;
  if p_sticker_type = 'question' and jsonb_array_length(v_options) <> 0 then raise exception 'Question stickers do not use options.'; end if;
  if p_sticker_type in ('poll','quiz') and jsonb_array_length(v_options) not between 2 and 4 then raise exception 'Polls and quizzes need 2–4 options.'; end if;
  if (select count(*) from public.story_interactive_stickers where story_id = p_story_id) >= 5 then
    raise exception 'A Story can contain at most five interactive stickers.';
  end if;
  if p_sticker_type in ('poll','quiz') and exists (
    select 1 from jsonb_array_elements_text(v_options) as options(value)
    where char_length(trim(options.value)) not between 1 and 80
  ) then raise exception 'Each sticker option must contain 1–80 characters.'; end if;
  if p_sticker_type = 'quiz' and (p_correct_option_index is null or p_correct_option_index < 0 or p_correct_option_index >= jsonb_array_length(v_options)) then
    raise exception 'Choose a valid correct quiz answer.';
  end if;
  if p_sticker_type <> 'quiz' and p_correct_option_index is not null then raise exception 'Only quizzes have a correct answer.'; end if;

  insert into public.story_interactive_stickers(story_id, owner_id, sticker_type, prompt, options)
  values (p_story_id, auth.uid(), p_sticker_type, trim(p_prompt), v_options)
  returning id into v_sticker_id;

  if p_sticker_type = 'quiz' then
    insert into public.story_quiz_answers(sticker_id, owner_id, correct_option_index)
    values (v_sticker_id, auth.uid(), p_correct_option_index);
  end if;
  return v_sticker_id;
end;
$create_story_sticker$;

create or replace function public.submit_story_sticker_response(
  p_sticker_id uuid,
  p_selected_option_index integer default null,
  p_answer_text text default null
)
returns table (response_id uuid, is_correct boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $submit_story_sticker$
declare
  v_sticker public.story_interactive_stickers%rowtype;
  v_correct_index integer;
  v_correct boolean := null;
  v_response_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to respond.'; end if;
  select * into v_sticker from public.story_interactive_stickers
  where id = p_sticker_id and active = true;
  if not found or not public.can_view_story(v_sticker.story_id, auth.uid()) then
    raise exception 'This Story sticker is not available.';
  end if;
  if v_sticker.owner_id = auth.uid() then raise exception 'You cannot respond to your own Story sticker.'; end if;

  if v_sticker.sticker_type = 'question' then
    if p_selected_option_index is not null or char_length(trim(coalesce(p_answer_text, ''))) not between 1 and 1000 then
      raise exception 'Enter a response between 1 and 1000 characters.';
    end if;
  else
    if p_answer_text is not null or p_selected_option_index is null
      or p_selected_option_index < 0
      or p_selected_option_index >= jsonb_array_length(v_sticker.options) then
      raise exception 'Choose one of the available options.';
    end if;
    if v_sticker.sticker_type = 'quiz' then
      select correct_option_index into v_correct_index
      from public.story_quiz_answers where sticker_id = p_sticker_id;
      v_correct := p_selected_option_index = v_correct_index;
    end if;
  end if;

  insert into public.story_sticker_responses(sticker_id, responder_id, selected_option_index, answer_text, is_correct)
  values (p_sticker_id, auth.uid(), p_selected_option_index, nullif(trim(coalesce(p_answer_text, '')), ''), v_correct)
  returning id into v_response_id;
  return query select v_response_id, v_correct;
exception
  when unique_violation then raise exception 'You have already responded to this Story sticker.';
end;
$submit_story_sticker$;

create or replace function public.get_story_sticker_results(p_sticker_id uuid)
returns table (option_index integer, response_count bigint)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $story_sticker_results$
declare
  v_sticker public.story_interactive_stickers%rowtype;
begin
  select * into v_sticker from public.story_interactive_stickers where id = p_sticker_id;
  if not found or not public.can_view_story(v_sticker.story_id, auth.uid()) then
    raise exception 'This Story sticker is not available.';
  end if;
  if v_sticker.owner_id <> auth.uid() and not exists (
    select 1 from public.story_sticker_responses r
    where r.sticker_id = p_sticker_id and r.responder_id = auth.uid()
  ) then raise exception 'Respond before viewing results.'; end if;
  if v_sticker.sticker_type = 'question' then raise exception 'Question responses are visible to the Story owner.'; end if;
  return query
    select options.option_index, count(r.id)::bigint
    from generate_series(0, jsonb_array_length(v_sticker.options) - 1) as options(option_index)
    left join public.story_sticker_responses r
      on r.sticker_id = p_sticker_id and r.selected_option_index = options.option_index
    group by options.option_index
    order by options.option_index;
end;
$story_sticker_results$;

revoke all on function public.create_story_interactive_sticker(uuid,text,text,jsonb,integer) from public, anon;
revoke all on function public.submit_story_sticker_response(uuid,integer,text) from public, anon;
revoke all on function public.get_story_sticker_results(uuid) from public, anon;
grant execute on function public.create_story_interactive_sticker(uuid,text,text,jsonb,integer) to authenticated;
grant execute on function public.submit_story_sticker_response(uuid,integer,text) to authenticated;
grant execute on function public.get_story_sticker_results(uuid) to authenticated;
