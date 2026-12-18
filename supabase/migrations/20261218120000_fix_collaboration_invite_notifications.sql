-- Collaboration invitations belong to user_media_posts, not the legacy posts table.
-- Keep notifications.post_id intact for existing notification types.
alter table public.notifications
  add column if not exists media_post_id uuid
  references public.user_media_posts(id) on delete cascade;

alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (kind = any (array[
    'follow'::text,
    'follow_request'::text,
    'like'::text,
    'save'::text,
    'comment'::text,
    'share'::text,
    'mention'::text,
    'message'::text,
    'system'::text,
    'channel_update'::text,
    'collab_invite'::text
  ]));

create or replace function public.notify_user_media_collab_invite()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  actor_handle text;
begin
  select p.handle into actor_handle
  from public.profiles p
  where p.id = new.invited_by;

  insert into public.notifications (
    recipient_id,
    actor_id,
    kind,
    media_post_id,
    body
  )
  values (
    new.collaborator_id,
    new.invited_by,
    'collab_invite',
    new.post_id,
    coalesce('@' || actor_handle, 'A Nexora creator') || ' invited you to collaborate on a post.'
  );

  return new;
end;
$function$;
