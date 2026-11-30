# Sponsored Pin scoring normalization proposal

Status: awaiting product approval. This proposal is not active reward logic.

## Proposed formula

Normalize each metric against the highest eligible promoter value in the same campaign:

- Verified result component = promoter verified results / campaign maximum verified results × 100.
- Genuine view component = promoter genuine views / campaign maximum genuine views × 100.
- Engagement component = promoter engagement / campaign maximum engagement × 100.
- If a campaign-wide maximum for a component is zero, that component contributes zero.

Final score:

`score = 0.40 × verified_result_component + 0.35 × genuine_view_component + 0.25 × engagement_component`

The resulting score is between 0 and 100. Ranking is campaign-relative, not a comparison between different campaigns.

## Proposed event counting

- Verified results: one profile visit per visitor per campaign, one follow per visitor/creator, and one enquiry per visitor/creator.
- Genuine views: one view per visitor, promoted post and UTC day.
- Engagement: one like, comment and share per visitor/post/type. Repeated comments by the same visitor on the same post do not inflate engagement.
- Only authenticated Nexora accounts at least 24 hours old contribute verified events.
- Device/network reuse creates a review flag, not an automatic disqualification.

## Tie-break

Persist a score-history row whenever a participant's score changes. For equal final scores, the earlier timestamp at which that exact score was first achieved ranks higher. If both timestamps are equal, use the stable participant UUID as the final deterministic tie-break.

## Financial settlement

Only after the campaign's settlement window and fraud review:
- Freeze the final eligible participant metrics and score history.
- Apply the already-approved Top 6 / Top 10 / Top 20 rank-weight arrays.
- Use deterministic largest-remainder allocation in integer minor units.
- If fewer than the tier capacity qualify, renormalize the qualifying rank weights proportionally; if nobody qualifies, return the pool to the owner's Promotional Balance.

## Decision needed

Approve this normalization approach, or specify another normalization rule before it is used to calculate cash rewards. No leaderboard rank or reward settlement will be calculated using this proposal until approved.
