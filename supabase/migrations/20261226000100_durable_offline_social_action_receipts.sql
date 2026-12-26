-- Durable, idempotent server-side receipts for actions replayed from the offline outbox.
create table if not exists public.nexora_offline_action_receipts (
  request_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  post_id uuid not null references public.user_media_posts(id) on delete cascade,
  result jsonb,
  created_at timestamptz not null default now()
);

create index if not exists nexora_offline_action_receipts_owner_created_idx
  on public.nexora_offline_action_receipts (owner_id, created_at desc);

alter table public.nexora_offline_action_receipts enable row level security;
revoke all on public.nexora_offline_action_receipts from anon, authenticated;

create or replace function public.apply_nexora_offline_social_action(
  p_request_id uuid,
  p_action text,
  p_post_id uuid,
  p_comment_text text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  inserted_request integer;
  existing_result jsonb;
  existing_action text;
  existing_post_id uuid;
  action_result jsonb;
  comment_id uuid;
  count_result integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_request_id is null or p_post_id is null then
    raise exception 'A request ID and post ID are required';
  end if;
  if p_action not in ('like', 'unlike', 'comment', 'bookmark', 'unbookmark', 'repost', 'unrepost') then
    raise exception 'Unsupported offline action';
  end if;

  insert into public.nexora_offline_action_receipts(request_id, owner_id, action, post_id)
  values (p_request_id, current_user_id, p_action, p_post_id)
  on conflict (request_id) do nothing;
  get diagnostics inserted_request = row_count;

  if inserted_request = 0 then
    select result, action, post_id
      into existing_result, existing_action, existing_post_id
    from public.nexora_offline_action_receipts
    where request_id = p_request_id and owner_id = current_user_id;
    if not found then
      raise exception 'Offline request ID is already in use';
    end if;
    if existing_action <> p_action or existing_post_id <> p_post_id then
      raise exception 'Offline request ID does not match its original action';
    end if;
    return coalesce(existing_result, '{}'::jsonb);
  end if;

  if p_action in ('bookmark', 'comment', 'repost', 'like') and not public.can_view_user_media_post(p_post_id) then
    raise exception 'Post not found or not available';
  end if;

  case p_action
    when 'like' then
      count_result := public.like_user_media_post(p_post_id);
      action_result := jsonb_build_object('count', count_result);
    when 'unlike' then
      count_result := public.unlike_user_media_post(p_post_id);
      action_result := jsonb_build_object('count', count_result);
    when 'comment' then
      if p_comment_text is null or char_length(btrim(p_comment_text)) not between 1 and 5000 then
        raise exception 'Comment must contain between 1 and 5000 characters';
      end if;
      comment_id := public.add_user_media_post_comment(p_post_id, p_comment_text);
      action_result := jsonb_build_object('comment_id', comment_id);
    when 'bookmark' then
      insert into public.user_media_post_bookmarks(user_id, post_id)
      values (current_user_id, p_post_id)
      on conflict do nothing;
      action_result := jsonb_build_object('saved', true);
    when 'unbookmark' then
      delete from public.user_media_post_bookmarks
      where user_id = current_user_id and post_id = p_post_id;
      action_result := jsonb_build_object('saved', false);
    when 'repost' then
      count_result := public.repost_user_media_post(p_post_id);
      action_result := jsonb_build_object('count', count_result);
    when 'unrepost' then
      count_result := public.unrepost_user_media_post(p_post_id);
      action_result := jsonb_build_object('count', count_result);
  end case;

  update public.nexora_offline_action_receipts
  set result = action_result
  where request_id = p_request_id and owner_id = current_user_id;

  return action_result;
end;
$$;

revoke all on function public.apply_nexora_offline_social_action(uuid, text, uuid, text) from public, anon;
grant execute on function public.apply_nexora_offline_social_action(uuid, text, uuid, text) to authenticated;
