-- Incoming call alerts are rendered in the Notifications > Calls tab.
-- Keep the existing allow-list intact while permitting the kind emitted by
-- public.notify_call_invite() for newly-created ringing call invites.
alter table public.notifications
  drop constraint if exists notifications_kind_check;

alter table public.notifications
  add constraint notifications_kind_check
  check (
    kind = any (
      array[
        'follow',
        'follow_request',
        'like',
        'save',
        'comment',
        'share',
        'mention',
        'message',
        'system',
        'channel_update',
        'collab_invite',
        'call'
      ]::text[]
    )
  );
