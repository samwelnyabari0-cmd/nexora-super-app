-- Extend existing private creator drafts to retain the complete Story editor session.
update storage.buckets set public = false, file_size_limit = 262144000 where id = 'creator-drafts';
alter table public.creator_drafts
  add column if not exists story_editor_state jsonb not null default '{}'::jsonb,
  add column if not exists story_audience text not null default 'everyone',
  add column if not exists story_reply_permission text not null default 'everyone';

alter table public.creator_drafts
  drop constraint if exists creator_drafts_story_audience_check,
  add constraint creator_drafts_story_audience_check check (story_audience in ('everyone','followers','close_friends')),
  drop constraint if exists creator_drafts_story_reply_permission_check,
  add constraint creator_drafts_story_reply_permission_check check (story_reply_permission in ('everyone','followers','nobody')),
  drop constraint if exists creator_drafts_story_editor_state_check,
  add constraint creator_drafts_story_editor_state_check check (jsonb_typeof(story_editor_state) = 'object');

create index if not exists creator_drafts_story_updated_idx
  on public.creator_drafts(user_id, updated_at desc)
  where content_type = 'story';
