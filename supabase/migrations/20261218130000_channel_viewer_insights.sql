-- Owner-only aggregate channel read insights. Individual viewer identities are never exposed.
-- Keep the privileged implementation outside the Data API exposed schemas.
CREATE SCHEMA IF NOT EXISTS nexora_private;
REVOKE ALL ON SCHEMA nexora_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA nexora_private TO authenticated;

CREATE OR REPLACE FUNCTION nexora_private.get_channel_message_seen_counts(p_channel_id uuid)
RETURNS TABLE(message_id uuid, seen_count bigint, member_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.channels c
    WHERE c.id = p_channel_id AND c.owner_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Only the channel owner can view channel insights.';
  END IF;

  RETURN QUERY
  SELECT
    cm.id AS message_id,
    count(m.user_id) FILTER (WHERE m.last_read_at >= cm.created_at) AS seen_count,
    count(m.user_id) AS member_count
  FROM public.channel_messages cm
  LEFT JOIN public.channel_members m ON m.channel_id = cm.channel_id
  WHERE cm.channel_id = p_channel_id
  GROUP BY cm.id, cm.created_at
  ORDER BY cm.created_at;
END;
$$;

REVOKE ALL ON FUNCTION nexora_private.get_channel_message_seen_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION nexora_private.get_channel_message_seen_counts(uuid) TO authenticated;

-- This public RPC runs as the caller; the narrowly scoped helper enforces ownership.
CREATE OR REPLACE FUNCTION public.get_channel_message_seen_counts(p_channel_id uuid)
RETURNS TABLE(message_id uuid, seen_count bigint, member_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, nexora_private, pg_temp
AS $$
  SELECT * FROM nexora_private.get_channel_message_seen_counts(p_channel_id);
$$;

REVOKE ALL ON FUNCTION public.get_channel_message_seen_counts(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_channel_message_seen_counts(uuid) TO authenticated;
