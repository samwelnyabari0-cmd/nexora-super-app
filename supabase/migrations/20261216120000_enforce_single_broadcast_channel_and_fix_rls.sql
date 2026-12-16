-- Enforce one broadcast channel per account and correct message RLS.
-- Existing production duplicate data was resolved before this constraint was applied.

DO $
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.channels'::regclass
      AND conname = 'channels_one_per_owner'
  ) THEN
    ALTER TABLE public.channels
      ADD CONSTRAINT channels_one_per_owner UNIQUE (owner_id);
  END IF;
END $;

DROP POLICY IF EXISTS "Joined members read channel messages" ON public.channel_messages;
CREATE POLICY "Joined members read channel messages"
ON public.channel_messages
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.channel_members m
    WHERE m.channel_id = channel_messages.channel_id
      AND m.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.channels c
    WHERE c.id = channel_messages.channel_id
      AND c.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Owners and permitted members post channel messages" ON public.channel_messages;
CREATE POLICY "Owners and permitted members post channel messages"
ON public.channel_messages
FOR INSERT
TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.channels c
    WHERE c.id = channel_messages.channel_id
      AND (
        c.owner_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1
          FROM public.channel_members m
          WHERE m.channel_id = c.id
            AND m.user_id = (SELECT auth.uid())
            AND (
              m.role IN ('owner', 'moderator')
              OR c.allow_member_replies = true
            )
        )
      )
  )
);
