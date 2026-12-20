export type ProfilePostCounters = { view_count: number | null; like_count: number | null; comment_count: number | null; share_count: number | null };

export function summarizeProfileInsights(rows: ProfilePostCounters[]) {
  return rows.reduce((total, row) => ({
    views: total.views + Math.max(0, Number(row.view_count) || 0),
    engagements: total.engagements + Math.max(0, Number(row.like_count) || 0) + Math.max(0, Number(row.comment_count) || 0) + Math.max(0, Number(row.share_count) || 0),
  }), { views: 0, engagements: 0 });
}
