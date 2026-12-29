-- Structured product details and broadcast-channel association for published posts.
ALTER TABLE public.user_media_posts
  ADD COLUMN IF NOT EXISTS product_tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS channel_id uuid REFERENCES public.channels(id) ON DELETE SET NULL;

ALTER TABLE public.channel_messages
  ADD COLUMN IF NOT EXISTS post_id uuid REFERENCES public.user_media_posts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS channel_messages_post_id_idx
  ON public.channel_messages (post_id) WHERE post_id IS NOT NULL;

ALTER TABLE public.user_media_posts
  DROP CONSTRAINT IF EXISTS user_media_posts_product_tags_valid,
  ADD CONSTRAINT user_media_posts_product_tags_valid
    CHECK (CASE WHEN jsonb_typeof(product_tags) = 'array' THEN jsonb_array_length(product_tags) <= 10 ELSE false END);

CREATE INDEX IF NOT EXISTS user_media_posts_channel_created_idx
  ON public.user_media_posts (channel_id, created_at DESC)
  WHERE channel_id IS NOT NULL;

-- A creator may associate a post only with a channel where they can publish.
DROP POLICY IF EXISTS "Owners can insert their posts" ON public.user_media_posts;
DROP POLICY IF EXISTS "Users can publish their own posts" ON public.user_media_posts;
CREATE POLICY "Users can publish their own posts"
  ON public.user_media_posts FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (
      channel_id IS NULL
      OR (audience = 'public' AND EXISTS (
        SELECT 1
        FROM public.channel_members m
        JOIN public.channels c ON c.id = m.channel_id
        WHERE m.channel_id = user_media_posts.channel_id
          AND m.user_id = (SELECT auth.uid())
          AND (m.role IN ('owner', 'moderator') OR c.allow_member_replies = true)
      ))
    )
  );

DROP POLICY IF EXISTS "Owners can update their posts" ON public.user_media_posts;
DROP POLICY IF EXISTS "Owners can update their media posts" ON public.user_media_posts;
CREATE POLICY "Owners can update their media posts"
  ON public.user_media_posts FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND (
      channel_id IS NULL
      OR (audience = 'public' AND EXISTS (
        SELECT 1
        FROM public.channel_members m
        JOIN public.channels c ON c.id = m.channel_id
        WHERE m.channel_id = user_media_posts.channel_id
          AND m.user_id = (SELECT auth.uid())
          AND (m.role IN ('owner', 'moderator') OR c.allow_member_replies = true)
      ))
    )
  );
