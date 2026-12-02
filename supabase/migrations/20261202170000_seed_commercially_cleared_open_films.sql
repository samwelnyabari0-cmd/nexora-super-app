-- Add explicit on-screen attribution and seed a small, rights-verified open-film catalogue.
alter table public.licensed_entertainment
  add column if not exists attribution_text text;

update public.licensed_entertainment
set attribution_text = coalesce(nullif(btrim(attribution_text), ''), provider_name)
where attribution_text is null or btrim(attribution_text) = '';

alter table public.licensed_entertainment
  alter column attribution_text set not null;

alter table public.licensed_entertainment
  drop constraint if exists licensed_entertainment_attribution_text_nonempty;

alter table public.licensed_entertainment
  add constraint licensed_entertainment_attribution_text_nonempty
  check (length(btrim(attribution_text)) > 0);

create unique index if not exists licensed_entertainment_playback_url_uidx
  on public.licensed_entertainment (playback_url);

insert into public.licensed_entertainment (
  title, synopsis, content_type, series_title, season_number, episode_number,
  release_year, genres, poster_url, playback_url, playback_type,
  provider_name, provider_url, duration_seconds, license_name, license_url,
  rights_evidence_url, attribution_text, commercial_use_allowed,
  rights_verified_at, is_published
) values
(
  'Big Buck Bunny', 'Complete Blender Foundation open short film. The original film and closing credits are played from the official Blender upload.',
  'movie', null, null, null, 2008, array['Animation','Comedy','Family'],
  'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
  'embed', 'Blender Foundation · Official YouTube',
  'https://www.youtube.com/watch?v=aqz-KE-bpKQ', 596,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://peach.blender.org/about/',
  '© copyright 2008, Blender Foundation / www.bigbuckbunny.org. Retain the complete original closing credits.',
  true, now(), true
),
(
  'Tears of Steel', 'Complete Blender Foundation open science-fiction short film. The official upload retains the film and its original credit scroll.',
  'movie', null, null, null, 2012, array['Science fiction','Drama','Live action'],
  'https://i.ytimg.com/vi/R6MlUcmOul8/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/R6MlUcmOul8',
  'embed', 'Blender Foundation · Official YouTube',
  'https://www.youtube.com/watch?v=R6MlUcmOul8', 720,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://mango.blender.org/about/',
  '(CC) Blender Foundation | mango.blender.org. Retain the complete original credit scroll.',
  true, now(), true
),
(
  'Cosmos Laundromat: First Cycle', 'Complete ten-minute pilot from the Blender Foundation open-film project. This is a short-film pilot, not a feature-length movie.',
  'movie', null, null, null, 2015, array['Animation','Fantasy','Comedy'],
  'https://i.ytimg.com/vi/Y-rmzh0PI3c/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/Y-rmzh0PI3c',
  'embed', 'Blender Foundation · Official YouTube',
  'https://www.youtube.com/watch?v=Y-rmzh0PI3c', 600,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://gooseberry.blender.org/license/',
  '(CC) Blender Foundation | gooseberry.blender.org. Retain the complete original credit scroll.',
  true, now(), true
),
(
  'Caminandes: Llamigos', 'Complete third episode of the Caminandes animated short-film series. The original Blender upload and credits are retained.',
  'episode', 'Caminandes', 1, 3, 2016, array['Animation','Comedy','Family'],
  'https://i.ytimg.com/vi/SkVqJ1SGeL0/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/SkVqJ1SGeL0',
  'embed', 'Blender Foundation · Official YouTube',
  'https://www.youtube.com/watch?v=SkVqJ1SGeL0', 150,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://commons.wikimedia.org/wiki/File:Caminandes_3_-_Llamigos_-_Blender_Animated_Short.webm',
  '(CC) Blender Foundation | studio.blender.org. Attribute the original Blender Foundation creators and retain the complete original credits.',
  true, now(), true
)
on conflict (playback_url) do nothing;

-- Admin-only audit trail for catalogue curation. No app-user write policies are created.
create table if not exists public.licensed_entertainment_admin_audit (
  id bigint generated always as identity primary key,
  title_id uuid references public.licensed_entertainment(id) on delete set null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('created', 'updated')),
  snapshot jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists licensed_entertainment_admin_audit_created_idx
  on public.licensed_entertainment_admin_audit (created_at desc);

alter table public.licensed_entertainment_admin_audit enable row level security;
revoke all on public.licensed_entertainment_admin_audit from anon, authenticated;
grant select on public.licensed_entertainment_admin_audit to service_role;

create or replace function public.admin_upsert_licensed_entertainment(
  p_actor_id uuid,
  p_id uuid,
  p_title text,
  p_synopsis text,
  p_content_type text,
  p_series_title text,
  p_season_number integer,
  p_episode_number integer,
  p_release_year integer,
  p_genres text[],
  p_poster_url text,
  p_playback_url text,
  p_playback_type text,
  p_provider_name text,
  p_provider_url text,
  p_subtitle_url text,
  p_subtitle_language text,
  p_duration_seconds integer,
  p_license_name text,
  p_license_url text,
  p_rights_evidence_url text,
  p_attribution_text text,
  p_commercial_use_allowed boolean,
  p_is_published boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
  v_action text;
begin
  if p_actor_id is null or not public.is_platform_admin(p_actor_id) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  if coalesce(btrim(p_title), '') = ''
    or p_content_type not in ('movie', 'episode')
    or p_playback_type not in ('video', 'embed')
    or coalesce(btrim(p_provider_name), '') = ''
    or coalesce(btrim(p_license_name), '') = ''
    or coalesce(btrim(p_attribution_text), '') = ''
    or coalesce(p_commercial_use_allowed, false) not in (true, false)
    or coalesce(p_playback_url, '') !~ '^https://'
    or coalesce(p_provider_url, '') !~ '^https://'
    or coalesce(p_license_url, '') !~ '^https://'
    or coalesce(p_rights_evidence_url, '') !~ '^https://'
    or (p_poster_url is not null and p_poster_url !~ '^https://')
    or (p_subtitle_url is not null and p_subtitle_url !~ '^https://')
  then
    raise exception 'Complete the title, HTTPS playback/source/license/evidence URLs, attribution and valid content type.' using errcode = '22023';
  end if;

  if p_content_type = 'episode' and (
    coalesce(btrim(p_series_title), '') = ''
    or coalesce(p_season_number, 0) < 1
    or coalesce(p_episode_number, 0) < 1
  ) then
    raise exception 'Episodes require a series title, season number and episode number.' using errcode = '22023';
  end if;

  if p_is_published is true then
    if not public.is_platform_super_admin(p_actor_id) then
      raise exception 'Only a Super Admin can publish entertainment titles.' using errcode = '42501';
    end if;
    if p_commercial_use_allowed is not true then
      raise exception 'Commercial-use rights must be confirmed before publishing.' using errcode = '22023';
    end if;
  end if;

  if p_id is null then
    insert into public.licensed_entertainment (
      title, synopsis, content_type, series_title, season_number, episode_number,
      release_year, genres, poster_url, playback_url, playback_type,
      provider_name, provider_url, subtitle_url, subtitle_language, duration_seconds,
      license_name, license_url, rights_evidence_url, attribution_text,
      commercial_use_allowed, rights_verified_at, is_published
    ) values (
      btrim(p_title), nullif(btrim(coalesce(p_synopsis, '')), ''), p_content_type,
      nullif(btrim(coalesce(p_series_title, '')), ''), p_season_number, p_episode_number,
      p_release_year, coalesce(p_genres, '{}'::text[]), p_poster_url,
      p_playback_url, p_playback_type, btrim(p_provider_name), p_provider_url,
      p_subtitle_url, nullif(btrim(coalesce(p_subtitle_language, '')), ''), p_duration_seconds,
      btrim(p_license_name), p_license_url, p_rights_evidence_url, btrim(p_attribution_text),
      coalesce(p_commercial_use_allowed, false),
      case when p_is_published then now() else null end,
      coalesce(p_is_published, false)
    ) returning id into v_id;
    v_action := 'created';
  else
    update public.licensed_entertainment
    set title = btrim(p_title),
      synopsis = nullif(btrim(coalesce(p_synopsis, '')), ''),
      content_type = p_content_type,
      series_title = nullif(btrim(coalesce(p_series_title, '')), ''),
      season_number = p_season_number,
      episode_number = p_episode_number,
      release_year = p_release_year,
      genres = coalesce(p_genres, '{}'::text[]),
      poster_url = p_poster_url,
      playback_url = p_playback_url,
      playback_type = p_playback_type,
      provider_name = btrim(p_provider_name),
      provider_url = p_provider_url,
      subtitle_url = p_subtitle_url,
      subtitle_language = nullif(btrim(coalesce(p_subtitle_language, '')), ''),
      duration_seconds = p_duration_seconds,
      license_name = btrim(p_license_name),
      license_url = p_license_url,
      rights_evidence_url = p_rights_evidence_url,
      attribution_text = btrim(p_attribution_text),
      commercial_use_allowed = coalesce(p_commercial_use_allowed, false),
      rights_verified_at = case when p_is_published then now() else null end,
      is_published = coalesce(p_is_published, false),
      updated_at = now()
    where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception 'Entertainment title not found.' using errcode = 'P0002';
    end if;
    v_action := 'updated';
  end if;

  insert into public.licensed_entertainment_admin_audit (title_id, actor_id, action, snapshot)
  values (
    v_id,
    p_actor_id,
    v_action,
    jsonb_build_object(
      'title', btrim(p_title),
      'content_type', p_content_type,
      'provider_url', p_provider_url,
      'license_name', btrim(p_license_name),
      'license_url', p_license_url,
      'rights_evidence_url', p_rights_evidence_url,
      'attribution_text', btrim(p_attribution_text),
      'commercial_use_allowed', coalesce(p_commercial_use_allowed, false),
      'is_published', coalesce(p_is_published, false)
    )
  );

  return v_id;
end;
$function$;

revoke all on function public.admin_upsert_licensed_entertainment(
  uuid, uuid, text, text, text, text, integer, integer, integer, text[], text,
  text, text, text, text, text, text, integer, text, text, text, text, boolean, boolean
) from public, anon, authenticated;
grant execute on function public.admin_upsert_licensed_entertainment(
  uuid, uuid, text, text, text, text, integer, integer, integer, text[], text,
  text, text, text, text, text, text, integer, text, text, text, text, boolean, boolean
) to service_role;
