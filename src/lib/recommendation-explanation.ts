type RecommendationPostSignals = {
  caption?: string | null;
  tags?: readonly string[] | null;
  createdAt?: string | null;
  likes?: number | null;
  comments?: readonly unknown[] | null;
  shares?: number | null;
  reposts?: number | null;
};

export function getRecommendationReasons(
  post: RecommendationPostSignals,
  interests: readonly string[],
  creatorFollowed: boolean,
  now = Date.now(),
): string[] {
  const reasons: string[] = [];
  if (creatorFollowed) reasons.push("You follow this creator");

  const caption = " " + (post.caption ?? "").toLocaleLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, " ").trim() + " ";
  const tags = (post.tags ?? []).map((tag) => tag.trim().toLocaleLowerCase());
  const matchingInterest = interests.find((rawInterest) => {
    const interest = rawInterest.trim().toLocaleLowerCase();
    if (!interest) return false;
    const phrase = interest.replace(/[^\\p{L}\\p{N}]+/gu, " ").trim();
    return Boolean(phrase) && (tags.includes(interest) || caption.includes(" " + phrase + " "));
  });
  if (matchingInterest) reasons.push("Matches your interest: " + matchingInterest.trim());

  const createdAt = post.createdAt ? Date.parse(post.createdAt) : Number.NaN;
  const ageMs = now - createdAt;
  if (Number.isFinite(createdAt) && ageMs >= 0 && ageMs <= 72 * 60 * 60 * 1000) {
    reasons.push("Recently published");
  }

  const engagement = (post.likes ?? 0)
    + (post.comments?.length ?? 0)
    + (post.shares ?? 0)
    + (post.reposts ?? 0);
  if (engagement > 0) reasons.push("People are engaging with this post");

  return reasons;
}
