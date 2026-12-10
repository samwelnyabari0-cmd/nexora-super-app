-- Track creator reach from authenticated, daily-deduplicated post views.
-- The aggregate remains in a non-exposed schema and is not readable by client roles.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists private.creator_feed_exposure_daily (
  creator_id uuid not null references auth.users(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_on date not null,
  created_at timestamptz not null default now(),
  primary key (creator_id, viewer_id, viewed_on),
  constraint creator_feed_exposure_not_self check (creator_id <> viewer_id)
);
create index if not exists creator_feed_exposure_daily_creator_date_idx
  on private.creator_feed_exposure_daily (creator_id, viewed_on desc);
alter table private.creator_feed_exposure_daily enable row level security;
revoke all on private.creator_feed_exposure_daily from public, anon, authenticated;

create or replace function private.record_creator_feed_exposure()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.creator_id is not null and new.viewer_id is not null
     and new.creator_id <> new.viewer_id then
    insert into private.creator_feed_exposure_daily (creator_id, viewer_id, viewed_on)
    values (new.creator_id, new.viewer_id, new.viewed_on)
    on conflict (creator_id, viewer_id, viewed_on) do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function private.record_creator_feed_exposure() from public, anon, authenticated;

drop trigger if exists capture_creator_feed_exposure on public.user_media_post_views;
create trigger capture_creator_feed_exposure
after insert on public.user_media_post_views
for each row execute function private.record_creator_feed_exposure();

-- Backfill existing verified view events so the fairness adjustment starts with
-- actual reach history instead of treating every existing creator as unseen.
insert into private.creator_feed_exposure_daily (creator_id, viewer_id, viewed_on)
select distinct creator_id, viewer_id, viewed_on
from public.user_media_post_views
where creator_id is not null and viewer_id is not null and creator_id <> viewer_id
  and viewed_on >= timezone('utc', now())::date - 6
on conflict (creator_id, viewer_id, viewed_on) do nothing;

create or replace function private.get_creator_exposure_bonus(p_creator_ids uuid[])
returns table (creator_id uuid, exposure_bonus numeric)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception using errcode = '28000', message = 'Authentication required';
  end if;
  if coalesce(cardinality(p_creator_ids), 0) > 10000 then
    raise exception using errcode = '22023', message = 'Too many creator IDs';
  end if;

  return query
  with requested as (
    select distinct candidate.creator_id
    from unnest(coalesce(p_creator_ids, array[]::uuid[])) as candidate(creator_id)
    where candidate.creator_id is not null
  ),
  recent_reach as (
    select exposure.creator_id, count(*)::numeric unique_viewers
    from private.creator_feed_exposure_daily exposure
    join requested r on r.creator_id = exposure.creator_id
    where exposure.viewed_on >= timezone('utc', now())::date - 6
    group by exposure.creator_id
  )
  select r.creator_id,
    round((8.0 / sqrt(1.0 + coalesce(reach.unique_viewers, 0) / 10.0))::numeric, 4)
  from requested r
  left join recent_reach reach on reach.creator_id = r.creator_id;
end;
$function$;
revoke all on function private.get_creator_exposure_bonus(uuid[]) from public, anon;
grant execute on function private.get_creator_exposure_bonus(uuid[]) to authenticated;

-- Reward meaningful retention relative to each video's length.
-- A completed short clip can compete with a longer video; images and media without
-- a positive duration receive no duration-normalized retention bonus.
create or replace function public.get_balanced_nexora_feed(p_limit integer default 20, p_offset integer default 0)
returns table(id uuid,user_id uuid,caption text,media_url text,media_type character varying,audience text,tags text[],content_type text,aspect_ratio text,framing_aspect_ratio text,focal_x double precision,focal_y double precision,zoom double precision,dominant_color text,duration_seconds integer,thumbnail_url text,media_storage_provider text,media_storage_key text,thumbnail_storage_provider text,thumbnail_storage_key text,created_at timestamptz,like_count integer,share_count integer,repost_count integer,comment_count integer,view_count integer,pillar public.content_pillar,feed_score numeric)
language sql stable set search_path=public
as $function$
with user_weights as (select pillar,weight from public.user_pillar_affinity where user_id=auth.uid()),
pillar_quotas as (
 select v.pillar,v.base_order,least(15,greatest(1,round(v.base_quota*5*coalesce(uw.weight,1.0))::integer)) quota
 from (values ('comedy'::public.content_pillar,1,2),('football'::public.content_pillar,2,1),('education'::public.content_pillar,3,1),('gaming'::public.content_pillar,4,1),('hustle'::public.content_pillar,5,1)) v(pillar,base_order,base_quota)
 left join user_weights uw on uw.pillar=v.pillar
),
schedule as (
 select pq.pillar,gs.slot_index,row_number() over(order by (gs.slot_index::numeric-0.5)/pq.quota,pq.base_order,gs.slot_index)::integer schedule_position,sum(pq.quota) over()::integer cycle_length
 from pillar_quotas pq cross join lateral generate_series(1,pq.quota) gs(slot_index)
),
creator_exposure as materialized (
 select exposure.creator_id, exposure.exposure_bonus
 from private.get_creator_exposure_bonus(
   array(
     select distinct p.user_id
     from public.user_media_posts p
     where p.user_id is not null
       and (p.audience='public' or p.user_id=auth.uid())
   )
 ) exposure
),
watch_signals as (
 select w.post_id,least(3600,sum(w.watch_seconds))::numeric watch_seconds,least(20,sum(w.replay_count))::numeric replay_count,least(10,sum(w.completion_count))::numeric viewer_completions
 from public.user_media_post_watch_signals w where w.user_id=auth.uid() and w.watched_on>=timezone('utc',now())::date-30 group by w.post_id
),
post_signals as (
 select p.*,
 coalesce(s.saves_count,0)::numeric saves_count,
 coalesce(ws.watch_seconds,0)::numeric viewer_watch_seconds,
 coalesce(ws.replay_count,0)::numeric viewer_replay_count,
 coalesce(ws.viewer_completions,0)::numeric viewer_completions,
 case when coalesce(p.duration_seconds,0)>0
   then least(1.0,coalesce(ws.watch_seconds,0)/p.duration_seconds::numeric)
   else 0.0
 end::numeric viewer_watch_ratio,
 coalesce(ce.exposure_bonus,0)::numeric creator_exposure_bonus,
 exists(select 1 from public.follows f where f.follower_id=auth.uid() and f.following_id=p.user_id) creator_is_followed
 from public.user_media_posts p
 left join lateral (select count(*) saves_count from public.user_media_post_bookmarks b where b.post_id=p.id) s on true
 left join watch_signals ws on ws.post_id=p.id
 left join creator_exposure ce on ce.creator_id=p.user_id
 where (p.audience='public' or p.user_id=auth.uid())
 and not exists(select 1 from public.user_media_post_not_interested ni where ni.post_id=p.id and ni.user_id=auth.uid())
),
scored_posts as (
 select p.*,
 ((case p.pillar when 'education' then p.like_count*1.0+p.saves_count*4.0+p.completion_count*3.0+p.share_count*2.5
 when 'football' then p.like_count*1.5+p.comment_count*3.0+p.share_count*2.5+p.saves_count*2.0
 else p.like_count*1.0+p.comment_count*2.0+p.completion_count*1.5+p.share_count*2.5+p.saves_count*2.0 end
 +least(p.viewer_watch_seconds,300)*0.04+least(p.viewer_replay_count,10)*1.5+least(p.viewer_completions,5)*2.0
 +p.viewer_watch_ratio*12.0+p.creator_exposure_bonus+p.repost_count*1.0
 +case when p.creator_is_followed then 8.0 else 0.0 end+10.0)*coalesce(uw.weight,1.0))
 /power(extract(epoch from(now()-p.created_at))/3600.0+2.0,case when p.pillar='football' then 1.6 else 1.2 end) feed_score
 from post_signals p left join user_weights uw on uw.pillar=p.pillar
),
ranked as (select s.*,row_number() over(partition by s.pillar order by s.feed_score desc,s.created_at desc,s.id) pillar_rank from scored_posts s),
scheduled_posts as (
 select r.*,s.schedule_position,s.cycle_length,((r.pillar_rank-1)/pq.quota)::integer cycle_index
 from ranked r join pillar_quotas pq on pq.pillar=r.pillar join schedule s on s.pillar=r.pillar and s.slot_index=((r.pillar_rank-1)%pq.quota)+1
)
select s.id,s.user_id,s.caption,s.media_url,s.media_type,s.audience,s.tags,s.content_type,s.aspect_ratio,s.framing_aspect_ratio,s.focal_x,s.focal_y,s.zoom,s.dominant_color,s.duration_seconds,s.thumbnail_url,s.media_storage_provider,s.media_storage_key,s.thumbnail_storage_provider,s.thumbnail_storage_key,s.created_at,s.like_count,s.share_count,s.repost_count,s.comment_count,s.view_count,s.pillar,round(s.feed_score::numeric,4)
from scheduled_posts s order by (s.cycle_index*s.cycle_length+s.schedule_position),s.feed_score desc
limit greatest(1,least(coalesce(p_limit,20),500)) offset greatest(0,coalesce(p_offset,0));
$function$;
