-- Persist creator-authored Reels studio metadata across devices.
CREATE TABLE IF NOT EXISTS public.reel_studio_metadata (
  post_id uuid PRIMARY KEY REFERENCES public.user_media_posts(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  scene_markers jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(scene_markers) = 'array'),
  alternate_cuts jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(alternate_cuts) = 'array'),
  provenance_claim text NOT NULL DEFAULT 'camera_original'
    CHECK (provenance_claim IN ('camera_original', 'ai_assisted', 'remixed', 'edited')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reel_studio_metadata_post_creator_unique UNIQUE (post_id, creator_id)
);

CREATE INDEX IF NOT EXISTS reel_studio_metadata_creator_updated_idx
  ON public.reel_studio_metadata (creator_id, updated_at DESC);

ALTER TABLE public.reel_studio_metadata ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reel_studio_metadata_read ON public.reel_studio_metadata;
CREATE POLICY reel_studio_metadata_read
  ON public.reel_studio_metadata
  FOR SELECT TO authenticated
  USING (
    creator_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.user_media_posts p
      JOIN public.profiles pr ON pr.id = p.user_id
      WHERE p.id = reel_studio_metadata.post_id
        AND p.user_id = reel_studio_metadata.creator_id
        AND p.content_type = 'reel'
        AND p.audience = 'public'
        AND COALESCE(pr.private_profile, false) = false
        AND COALESCE(pr.discoverable, true) = true
    )
  );

DROP POLICY IF EXISTS reel_studio_metadata_insert_owner ON public.reel_studio_metadata;
CREATE POLICY reel_studio_metadata_insert_owner
  ON public.reel_studio_metadata
  FOR INSERT TO authenticated
  WITH CHECK (
    creator_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_media_posts p
      WHERE p.id = reel_studio_metadata.post_id
        AND p.user_id = (SELECT auth.uid())
        AND p.content_type = 'reel'
    )
  );

DROP POLICY IF EXISTS reel_studio_metadata_update_owner ON public.reel_studio_metadata;
CREATE POLICY reel_studio_metadata_update_owner
  ON public.reel_studio_metadata
  FOR UPDATE TO authenticated
  USING (creator_id = (SELECT auth.uid()))
  WITH CHECK (
    creator_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.user_media_posts p
      WHERE p.id = reel_studio_metadata.post_id
        AND p.user_id = (SELECT auth.uid())
        AND p.content_type = 'reel'
    )
  );

DROP POLICY IF EXISTS reel_studio_metadata_delete_owner ON public.reel_studio_metadata;
CREATE POLICY reel_studio_metadata_delete_owner
  ON public.reel_studio_metadata
  FOR DELETE TO authenticated
  USING (creator_id = (SELECT auth.uid()));

REVOKE ALL ON public.reel_studio_metadata FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reel_studio_metadata TO authenticated;
GRANT ALL ON public.reel_studio_metadata TO service_role;