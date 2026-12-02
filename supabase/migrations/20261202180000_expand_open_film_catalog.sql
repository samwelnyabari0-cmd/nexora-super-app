-- Complete the initial Caminandes season and add the licensed Sintel open short film.
-- Correct runtimes to match the original embedded videos including credits.
update public.licensed_entertainment
set duration_seconds = 734
where playback_url = 'https://www.youtube-nocookie.com/embed/R6MlUcmOul8';

update public.licensed_entertainment
set duration_seconds = 730,
    synopsis = 'Complete twelve-minute pilot from the Blender Foundation open-film project. This is a short-film pilot, not a feature-length movie.'
where playback_url = 'https://www.youtube-nocookie.com/embed/Y-rmzh0PI3c';

insert into public.licensed_entertainment (
  title, synopsis, content_type, series_title, season_number, episode_number,
  release_year, genres, poster_url, playback_url, playback_type,
  provider_name, provider_url, duration_seconds, license_name, license_url,
  rights_evidence_url, attribution_text, commercial_use_allowed,
  rights_verified_at, is_published
) values
(
  'Caminandes: Llama Drama',
  'Complete first episode of the Caminandes animated short-film series. Original creator upload is embedded without edits.',
  'episode', 'Caminandes', 1, 1, 2013, array['Animation','Comedy','Family'],
  'https://i.ytimg.com/vi/JOhiWY7XmoY/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/JOhiWY7XmoY',
  'embed', 'Pablo Vazquez · Original creator YouTube',
  'https://www.youtube.com/watch?v=JOhiWY7XmoY', 90,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://commons.wikimedia.org/wiki/File:Caminandes-_Llama_Drama_-_Short_Movie.ogv',
  'Pablo Vazquez, Beorn Leonard, Francesco Siddi; music and sound: Jan Morgenstern. CC BY 3.0. Original creator upload and complete credits retained.',
  true, now(), true
),
(
  'Caminandes: Gran Dillama',
  'Complete second episode of the Caminandes animated short-film series. The original Blender Foundation upload is embedded without edits.',
  'episode', 'Caminandes', 1, 2, 2013, array['Animation','Comedy','Family'],
  'https://i.ytimg.com/vi/Z4C82eyhwgU/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/Z4C82eyhwgU',
  'embed', 'Blender Foundation · Original YouTube',
  'https://www.youtube.com/watch?v=Z4C82eyhwgU', 146,
  'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/',
  'https://commons.wikimedia.org/wiki/File:Caminandes_-_Gran_Dillama_-_Blender_Foundation%27s_new_Open_Movie.webm',
  'Blender Foundation | caminandes.com. CC BY-SA 3.0. Original upload is embedded unchanged and its credits are retained.',
  true, now(), true
),
(
  'Sintel',
  'Complete Blender Foundation open short film. The official film is approximately fifteen minutes; the original full credits scroll is retained.',
  'movie', null, null, null, 2010, array['Animation','Fantasy','Adventure'],
  'https://i.ytimg.com/vi/eRsGyueVLvQ/hqdefault.jpg',
  'https://www.youtube-nocookie.com/embed/eRsGyueVLvQ',
  'embed', 'Blender Foundation · Official YouTube',
  'https://www.youtube.com/watch?v=eRsGyueVLvQ', 888,
  'CC BY 3.0', 'https://creativecommons.org/licenses/by/3.0/',
  'https://durian.blender.org/sharing/',
  '© copyright Blender Foundation | durian.blender.org. CC BY 3.0. Retain the entire original credits scroll.',
  true, now(), true
)
on conflict (playback_url) do nothing;
