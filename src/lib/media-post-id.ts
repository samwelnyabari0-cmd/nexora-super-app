type MediaPostIdentity = {
  id: string;
  mediaPostId?: string | null;
};

/**
 * Resolve a feed-card identifier to the canonical user_media_posts row id.
 * Some cards use a presentation id while retaining the persisted media row id.
 */
export function resolveMediaPostId(posts: MediaPostIdentity[], requestedId: string): string {
  const match = posts.find((post) => post.id === requestedId || post.mediaPostId === requestedId);
  return match?.mediaPostId || match?.id || requestedId;
}
