-- Persist per-slide carousel composition for published posts and creator drafts.
alter table public.user_media_posts
  add column if not exists media_items jsonb not null default '[]'::jsonb;
alter table public.creator_drafts
  add column if not exists media_composition jsonb not null default '{}'::jsonb;
comment on column public.user_media_posts.media_items is
  'Ordered slide metadata: media kind, storage path/provider, frame ratio, focal point, zoom and cover flag.';
comment on column public.creator_drafts.media_composition is
  'Versioned carousel draft state including order, per-slide crop settings and selected cover.';
