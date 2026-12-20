export type ProfilePostCounters = { view_count: number | null; like_count: number | null; comment_count: number | null; share_count: number | null };

export type DailyFollowChange = { date: string; follows: number; unfollows: number };
export type WeeklyProfileTrend = {
  weekStart: string;
  follows: number;
  unfollows: number;
  netFollowers: number;
  interactions: number;
};

const safeCount = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

export function summarizeProfileInsights(rows: ProfilePostCounters[]) {
  return rows.reduce((total, row) => ({
    views: total.views + safeCount(row.view_count),
    engagements: total.engagements + safeCount(row.like_count) + safeCount(row.comment_count) + safeCount(row.share_count),
  }), { views: 0, engagements: 0 });
}

function utcDateKey(value: string) {
  const date = new Date(value.length === 10 ? value + "T00:00:00.000Z" : value);
  if (Number.isNaN(date.getTime())) return null;
  if (value.length !== 10) date.setTime(date.getTime() + 3 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

function mondayOf(dateKey: string) {
  const date = new Date(dateKey + "T00:00:00.000Z");
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

export function buildWeeklyProfileTrends(
  dailyFollows: DailyFollowChange[],
  interactionDates: string[],
  rangeStart: string,
  rangeEnd: string,
): WeeklyProfileTrend[] {
  const startKey = utcDateKey(rangeStart);
  const endKey = utcDateKey(rangeEnd);
  if (!startKey || !endKey || startKey > endKey) return [];

  const firstWeek = mondayOf(startKey);
  const lastWeek = mondayOf(endKey);
  const weeks: WeeklyProfileTrend[] = [];
  for (let cursor = new Date(firstWeek + "T00:00:00.000Z"); cursor.toISOString().slice(0, 10) <= lastWeek; cursor.setUTCDate(cursor.getUTCDate() + 7)) {
    weeks.push({
      weekStart: cursor.toISOString().slice(0, 10),
      follows: 0,
      unfollows: 0,
      netFollowers: 0,
      interactions: 0,
    });
  }

  const byWeek = new Map(weeks.map((week) => [week.weekStart, week]));
  dailyFollows.forEach((event) => {
    const day = utcDateKey(event.date);
    if (!day || day < startKey || day > endKey) return;
    const week = byWeek.get(mondayOf(day));
    if (!week) return;
    week.follows += safeCount(event.follows);
    week.unfollows += safeCount(event.unfollows);
  });
  weeks.forEach((week) => { week.netFollowers = week.follows - week.unfollows; });

  interactionDates.forEach((value) => {
    const day = utcDateKey(value);
    if (!day || day < startKey || day > endKey) return;
    const week = byWeek.get(mondayOf(day));
    if (week) week.interactions += 1;
  });

  return weeks;
}
