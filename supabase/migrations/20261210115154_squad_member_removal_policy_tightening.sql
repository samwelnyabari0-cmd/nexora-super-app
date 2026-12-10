-- Remove the older broad admin-delete policy; the role-scoped policy from
-- squad_community_controls now governs manager removals. The separate
-- Non-creators may leave clubs policy continues to let each non-creator leave.
drop policy if exists "Members may leave and admins may remove members" on public.club_memberships;
