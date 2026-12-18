-- Broadcast channel live updates and public read access.
-- Public channels expose their updates, polls, and reactions; private channels remain
-- restricted to their owner and joined members through the existing policies.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'channel_poll_votes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_poll_votes;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'channel_message_reactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_message_reactions;
  END IF;
END
$$;

DROP POLICY IF EXISTS "Public channels expose updates" ON public.channel_messages;
CREATE POLICY "Public channels expose updates"
  ON public.channel_messages
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.channels c
      WHERE c.id = channel_messages.channel_id AND c.is_public = true
    )
  );

DROP POLICY IF EXISTS "Public channels expose poll votes" ON public.channel_poll_votes;
CREATE POLICY "Public channels expose poll votes"
  ON public.channel_poll_votes
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.channel_messages cm
      JOIN public.channels c ON c.id = cm.channel_id
      WHERE cm.id = channel_poll_votes.message_id AND c.is_public = true
    )
  );

DROP POLICY IF EXISTS "Public channels expose reactions" ON public.channel_message_reactions;
CREATE POLICY "Public channels expose reactions"
  ON public.channel_message_reactions
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.channel_messages cm
      JOIN public.channels c ON c.id = cm.channel_id
      WHERE cm.id = channel_message_reactions.message_id AND c.is_public = true
    )
  );
