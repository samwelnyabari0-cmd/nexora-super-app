-- Remove project-wide default grants from these new tables, then grant only required operations.
revoke all on table
  public.profile_highlights,
  public.highlight_items,
  public.channels,
  public.channel_members,
  public.channel_messages
from public, anon, authenticated;

grant select on public.profile_highlights, public.highlight_items to anon, authenticated;
grant insert, update, delete on public.profile_highlights, public.highlight_items to authenticated;

grant select (id, owner_id, name, description, avatar_url, is_public, allow_member_replies, created_at)
  on public.channels to anon, authenticated;
grant insert (owner_id, name, description, avatar_url, is_public, allow_member_replies)
  on public.channels to authenticated;
grant update (name, description, avatar_url, is_public, allow_member_replies)
  on public.channels to authenticated;
grant delete on public.channels to authenticated;

grant select on public.channel_members to anon, authenticated;
grant delete on public.channel_members to authenticated;

grant select, insert, delete on public.channel_messages to authenticated;
