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
