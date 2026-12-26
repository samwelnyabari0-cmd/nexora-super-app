-- Make queued media comments safe to retry after a lost response.
alter table public.user_media_post_comments
  add column if not exists client_request_id uuid;

create unique index if not exists user_media_post_comments_client_request_uidx
  on public.user_media_post_comments (user_id, client_request_id)
  where client_request_id is not null;

create or replace function public.add_user_media_post_comment_idempotent(
  target_post_id uuid,
  comment_text text,
  client_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  new_comment_id uuid;
  inserted_rows integer;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if client_request_id is null then
    raise exception 'Client request ID is required';
  end if;
  if comment_text is null or char_length(btrim(comment_text)) not between 1 and 5000 then
    raise exception 'Comment must contain between 1 and 5000 characters';
  end if;
  if not exists (
    select 1
    from public.user_media_posts p
    where p.id = target_post_id
      and (
        p.user_id = current_user_id
        or (
          p.audience = 'public'
          and (
            not coalesce((select pr.private_profile from public.profiles pr where pr.id = p.user_id), false)
            or exists (
              select 1 from public.follows f
              where f.follower_id = current_user_id and f.following_id = p.user_id
            )
          )
        )
        or (
          p.audience = 'subscribers'
          and public.is_active_creator_subscriber(p.user_id)
          and (
            not coalesce((select pr.private_profile from public.profiles pr where pr.id = p.user_id), false)
            or exists (
              select 1 from public.follows f
              where f.follower_id = current_user_id and f.following_id = p.user_id
            )
          )
        )
      )
  ) then
    raise exception 'Post not found or not available';
  end if;

  insert into public.user_media_post_comments(post_id, user_id, text, client_request_id)
  values (target_post_id, current_user_id, btrim(comment_text), client_request_id)
  on conflict (user_id, client_request_id) where client_request_id is not null do nothing
  returning id into new_comment_id;
  get diagnostics inserted_rows = row_count;

  if inserted_rows = 0 then
    select id into new_comment_id
    from public.user_media_post_comments
    where user_id = current_user_id and client_request_id = add_user_media_post_comment_idempotent.client_request_id;
  else
    update public.user_media_posts
    set comment_count = coalesce(comment_count, 0) + 1
    where id = target_post_id;
  end if;

  return new_comment_id;
end;
$$;

revoke all on function public.add_user_media_post_comment_idempotent(uuid, text, uuid) from public, anon;
grant execute on function public.add_user_media_post_comment_idempotent(uuid, text, uuid) to authenticated;
