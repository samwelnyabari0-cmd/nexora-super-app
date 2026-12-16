-- Complete broadcast-channel publishing, polls, reactions, and reply controls.
ALTER TABLE public.channel_messages
  ADD COLUMN IF NOT EXISTS message_type text NOT NULL DEFAULT 'update',
  ADD COLUMN IF NOT EXISTS poll_options jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.channel_messages'::regclass AND conname='channel_messages_message_type_check') THEN
    ALTER TABLE public.channel_messages ADD CONSTRAINT channel_messages_message_type_check CHECK (message_type IN ('update','poll'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.channel_messages'::regclass AND conname='channel_messages_poll_options_check') THEN
    ALTER TABLE public.channel_messages ADD CONSTRAINT channel_messages_poll_options_check CHECK (
      (message_type = 'update' AND poll_options IS NULL)
      OR (message_type = 'poll' AND jsonb_typeof(poll_options) = 'array' AND jsonb_array_length(poll_options) BETWEEN 2 AND 6)
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.channel_poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.channel_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  option_index integer NOT NULL CHECK (option_index BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id)
);
ALTER TABLE public.channel_poll_votes ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.channel_message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.channel_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id, emoji)
);
ALTER TABLE public.channel_message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage channel reply settings" ON public.channels;
CREATE POLICY "Owners manage channel reply settings" ON public.channels
FOR UPDATE TO authenticated
USING (owner_id = (SELECT auth.uid()))
WITH CHECK (owner_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Channel members read poll votes" ON public.channel_poll_votes;
CREATE POLICY "Channel members read poll votes" ON public.channel_poll_votes
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channel_members m ON m.channel_id = cm.channel_id
    WHERE cm.id = channel_poll_votes.message_id AND m.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.id = channel_poll_votes.message_id AND c.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Joined members vote in channel polls" ON public.channel_poll_votes;
CREATE POLICY "Joined members vote in channel polls" ON public.channel_poll_votes
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channel_members m ON m.channel_id = cm.channel_id
    WHERE cm.id = channel_poll_votes.message_id
      AND cm.message_type = 'poll'
      AND m.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Members change their poll vote" ON public.channel_poll_votes;
CREATE POLICY "Members change their poll vote" ON public.channel_poll_votes
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channel_members m ON m.channel_id = cm.channel_id
    WHERE cm.id = channel_poll_votes.message_id
      AND cm.message_type = 'poll'
      AND m.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Members remove their poll vote" ON public.channel_poll_votes;
CREATE POLICY "Members remove their poll vote" ON public.channel_poll_votes
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Channel members read message reactions" ON public.channel_message_reactions;
CREATE POLICY "Channel members read message reactions" ON public.channel_message_reactions
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channel_members m ON m.channel_id = cm.channel_id
    WHERE cm.id = channel_message_reactions.message_id AND m.user_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channels c ON c.id = cm.channel_id
    WHERE cm.id = channel_message_reactions.message_id AND c.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Members react to channel messages" ON public.channel_message_reactions;
CREATE POLICY "Members react to channel messages" ON public.channel_message_reactions
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.channel_messages cm
    JOIN public.channel_members m ON m.channel_id = cm.channel_id
    WHERE cm.id = channel_message_reactions.message_id AND m.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Members remove their message reactions" ON public.channel_message_reactions;
CREATE POLICY "Members remove their message reactions" ON public.channel_message_reactions
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

-- Private Realtime subscriptions are authorized only for this channel's owner and members.
DROP POLICY IF EXISTS "Broadcast channel members receive channel changes" ON realtime.messages;
CREATE POLICY "Broadcast channel members receive channel changes"
ON realtime.messages FOR SELECT TO authenticated
USING (
  extension = 'postgres_changes'
  AND realtime.topic() LIKE 'nexora-channel-%'
  AND EXISTS (
    SELECT 1 FROM public.channels c
    WHERE ('nexora-channel-' || c.id::text) = realtime.topic()
      AND (
        c.owner_id = (SELECT auth.uid())
        OR EXISTS (
          SELECT 1 FROM public.channel_members m
          WHERE m.channel_id = c.id AND m.user_id = (SELECT auth.uid())
        )
      )
  )
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.channel_poll_votes TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.channel_message_reactions TO authenticated;
