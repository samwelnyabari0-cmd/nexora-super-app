# Nexora entertainment rights curation

The public catalog is intentionally empty until titles have been cleared for commercial use. Free-to-view metadata or a public video URL is not proof that Nexora may stream the work.

## Required review for every title

Before inserting a title into `public.licensed_entertainment`, a trusted operator must:

1. Confirm the uploader or distributor controls the audiovisual rights for the exact film or episode.
2. Confirm the license or written permission explicitly allows commercial use, online streaming/embedding, and the territories where Nexora is available.
3. Exclude any license marked NonCommercial (NC), and record the exact license version and canonical license URL.
4. Keep a durable rights-evidence URL, such as the creator's signed distribution permission or the original license page for the exact work.
5. Confirm the provider permits the intended player/embed and that the playback URL is HTTPS.
6. Set `commercial_use_allowed = true`, record `rights_verified_at`, and only then set `is_published = true`.

A public-domain determination must be checked for the territories in which Nexora operates; do not infer worldwide public-domain status from a title's age or a US-only determination.

## Publishing access

The application roles can read only published, commercially cleared titles. Catalog writes are deliberately not granted to anonymous or authenticated app users. A trusted operator can add or update reviewed rows through the Supabase SQL editor or a protected administrative process.

## Example insert template

Replace every example value with information reviewed for the actual title. This is a template only and must not be run unchanged.

```sql
insert into public.licensed_entertainment (
  title, synopsis, content_type, release_year, genres, poster_url,
  playback_url, playback_type, provider_name, provider_url,
  license_name, license_url, rights_evidence_url,
  commercial_use_allowed, rights_verified_at, is_published
) values (
  'Example title', 'Short description', 'movie', 2024, array['Drama'], null,
  'https://media.example.com/title.mp4', 'video', 'Rights holder',
  'https://rights-holder.example.com',
  'CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/',
  'https://rights-holder.example.com/permissions/title',
  true, now(), true
);
```

For an episode, also provide `series_title`, `season_number`, and `episode_number`. Do not use the example domains or claim this sample title exists.
