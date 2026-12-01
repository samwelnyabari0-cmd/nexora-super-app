-- Keep engagement scores aligned with reversible social actions.
-- Historical score rows remain immutable; the current score is recomputed after
-- an unlike, unfollow or deletion of the final comment for a post/user pair.

create or replace function public.reverse_sponsored_pin_post_interaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
  v_type text;
begin
  if old.kind = 'like' then v_type := 'like';
  elsif old.kind = 'share' then v_type := 'share';
  else return old;
  end if;

  for v_campaign in
    select id from public.promotion_campaigns
    where post_id = old.post_id and campaign_type = 'sponsored_pin' and status <> 'completed'
  loop
    delete from public.sponsored_pin_attribution_events
    where campaign_id = v_campaign.id
      and event_type = v_type
      and event_reference = v_type || ':' || old.post_id::text || ':' || old.actor_id::text;
  end loop;
  return old;
end;
$$;

create or replace function public.reverse_sponsored_pin_post_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
begin
  if exists (
    select 1 from public.post_comments
    where post_id = old.post_id and user_id = old.user_id
  ) then
    return old;
  end if;

  for v_campaign in
    select id from public.promotion_campaigns
    where post_id = old.post_id and campaign_type = 'sponsored_pin' and status <> 'completed'
  loop
    delete from public.sponsored_pin_attribution_events
    where campaign_id = v_campaign.id
      and event_type = 'comment'
      and event_reference = 'comment:' || old.post_id::text || ':' || old.user_id::text;
  end loop;
  return old;
end;
$$;

create or replace function public.reverse_sponsored_pin_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_campaign record;
begin
  for v_campaign in
    select id from public.promotion_campaigns
    where owner_id = old.following_id and campaign_type = 'sponsored_pin' and status <> 'completed'
  loop
    delete from public.sponsored_pin_attribution_events
    where campaign_id = v_campaign.id
      and event_type = 'follow'
      and event_reference = 'follow:' || old.follower_id::text || ':' || old.following_id::text;
  end loop;
  return old;
end;
$$;

revoke all on function public.reverse_sponsored_pin_post_interaction()
  from public, anon, authenticated;
revoke all on function public.reverse_sponsored_pin_post_comment()
  from public, anon, authenticated;
revoke all on function public.reverse_sponsored_pin_follow()
  from public, anon, authenticated;

do $$
begin
  if to_regclass('public.post_interactions') is not null then
    execute 'drop trigger if exists sponsored_pin_post_interaction_reversal on public.post_interactions';
    execute 'create trigger sponsored_pin_post_interaction_reversal after delete on public.post_interactions for each row execute function public.reverse_sponsored_pin_post_interaction()';
  end if;
  if to_regclass('public.post_comments') is not null then
    execute 'drop trigger if exists sponsored_pin_post_comment_reversal on public.post_comments';
    execute 'create trigger sponsored_pin_post_comment_reversal after delete on public.post_comments for each row execute function public.reverse_sponsored_pin_post_comment()';
  end if;
  if to_regclass('public.follows') is not null then
    execute 'drop trigger if exists sponsored_pin_follow_reversal on public.follows';
    execute 'create trigger sponsored_pin_follow_reversal after delete on public.follows for each row execute function public.reverse_sponsored_pin_follow()';
  end if;
end;
$$;
