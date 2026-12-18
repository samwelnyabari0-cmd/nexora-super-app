-- Rich media and voice notes for channel updates.
ALTER TABLE public.channel_messages
  ADD COLUMN IF NOT EXISTS media_storage_provider text,
  ADD COLUMN IF NOT EXISTS media_storage_key text,
  ADD COLUMN IF NOT EXISTS media_content_type text,
  ADD COLUMN IF NOT EXISTS media_type text;

ALTER TABLE public.channel_messages
  ADD CONSTRAINT channel_messages_media_provider_check
    CHECK (media_storage_provider IS NULL OR media_storage_provider = 'r2'),
  ADD CONSTRAINT channel_messages_media_type_check
    CHECK (media_type IS NULL OR media_type = ANY (ARRAY['image'::text, 'video'::text, 'audio'::text])),
  ADD CONSTRAINT channel_messages_media_reference_check
    CHECK (
      (media_type IS NULL AND media_storage_provider IS NULL AND media_storage_key IS NULL AND media_content_type IS NULL)
      OR
      (message_type = 'update'
       AND media_type IS NOT NULL
       AND media_storage_provider = 'r2'
       AND media_storage_key IS NOT NULL
       AND media_storage_key LIKE sender_id::text || '/channels/%'
       AND media_content_type IS NOT NULL
       AND ((media_type = 'image' AND media_content_type LIKE 'image/%')
         OR (media_type = 'video' AND media_content_type LIKE 'video/%')
         OR (media_type = 'audio' AND media_content_type LIKE 'audio/%')))
    );

CREATE INDEX IF NOT EXISTS channel_messages_media_idx
  ON public.channel_messages (channel_id, created_at DESC)
  WHERE media_storage_key IS NOT NULL;

COMMENT ON COLUMN public.channel_messages.media_storage_key IS
  'Private R2 object key under sender_id/channels; playback is signed only after caller RLS checks.';
