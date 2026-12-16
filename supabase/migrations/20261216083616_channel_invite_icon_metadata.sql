drop function if exists public.get_channel_by_invite(uuid, text);
create function public.get_channel_by_invite(p_channel_id uuid, p_invite_code text)
returns table (
  id uuid, owner_id uuid, name text, description text, avatar_url text, avatar_icon text,
  is_public boolean, allow_member_replies boolean, created_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id, c.owner_id, c.name, c.description, c.avatar_url, c.avatar_icon,
         c.is_public, c.allow_member_replies, c.created_at
  from public.channels c
  where c.id = p_channel_id and c.is_public = false
    and c.invite_code = p_invite_code and auth.uid() is not null;
$$;
revoke all on function public.get_channel_by_invite(uuid, text) from public, anon;
grant execute on function public.get_channel_by_invite(uuid, text) to authenticated;
