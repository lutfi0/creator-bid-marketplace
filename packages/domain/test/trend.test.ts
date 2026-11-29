import { describe, expect, it } from 'vitest';
import { RISING_FOLLOWER_GROWTH, trend, type TrendPoint } from '../src';

/** Weekly points ending today, built from a weekly growth rate for followers and for views. */
function series(followersToday: number, followersWeekly: number, viewsWeekly: number, weeks = 12): TrendPoint[] {
  const end = Date.parse('2026-11-28');
  return Array.from({ length: weeks + 1 }, (_, index) => {
    const weeksAgo = weeks - index;
    return {
      date: new Date(end - weeksAgo * 7 * 86_400_000).toISOString().slice(0, 10),
      followers: Math.round(followersToday / (1 + followersWeekly) ** weeksAgo),
      avgViews: Math.round((followersToday * 0.4) / (1 + viewsWeekly) ** weeksAgo),
      engagementRate: 0.07,
    };
  });
}

describe('trend', () => {
  it('reads growth over four and twelve weeks from dated points', () => {
    const t = trend(series(110_000, 0.01, 0.02));
    expect(t.followers4w).toBeCloseTo(1.01 ** 4 - 1, 3);
    expect(t.followers12w).toBeCloseTo(1.01 ** 12 - 1, 3);
    expect(t.views4w).toBeCloseTo(1.02 ** 4 - 1, 2);
    expect(t.points).toBe(13);
  });

  it('calls a creator rising only when followers and views both grow', () => {
    // A mid-size account needs 5% in four weeks: 1.5% a week is 6.1%.
    expect(trend(series(120_000, 0.015, 0.03)).rising).toBe(true);
    // Followers without views: what bought followers look like.
    expect(trend(series(120_000, 0.015, 0)).rising).toBe(false);
    // Views without followers.
    expect(trend(series(120_000, 0.002, 0.04)).rising).toBe(false);
  });

  it('asks more growth of a small account than of a large one', () => {
    // 6% in four weeks is rising for 120K followers and not for 6K, where 12% is needed.
    expect(RISING_FOLLOWER_GROWTH.nano).toBeGreaterThan(RISING_FOLLOWER_GROWTH.mid);
    expect(trend(series(120_000, 0.015, 0.03)).rising).toBe(true);
    expect(trend(series(6_000, 0.015, 0.03)).rising).toBe(false);
    expect(trend(series(6_000, 0.035, 0.03)).rising).toBe(true);
  });

  it('does not call a rebound after a fall rising', () => {
    const points = series(120_000, 0.02, 0.03, 4).map((point) => ({ ...point }));
    // Twelve weeks ago the account was larger than today.
    points.unshift({ date: '2026-09-05', followers: 140_000, avgViews: 60_000, engagementRate: 0.07 });
    const t = trend(points);
    expect(t.followers4w).toBeGreaterThan(0.05);
    expect(t.followers12w).toBeLessThan(0);
    expect(t.rising).toBe(false);
  });

  it('reports a fall as down and a quiet account as flat', () => {
    expect(trend(series(120_000, -0.012, -0.03)).direction).toBe('down');
    expect(trend(series(120_000, 0.001, 0.002)).direction).toBe('flat');
  });

  it('has nothing to say about a single point or none', () => {
    expect(trend([]).rising).toBe(false);
    const one = trend([{ date: '2026-11-28', followers: 10, avgViews: 5, engagementRate: 0.1 }]);
    expect(one.followers4w).toBeNull();
    expect(one.direction).toBe('flat');
  });

  it('does not care about the order of the points', () => {
    const points = series(120_000, 0.015, 0.03);
    expect(trend([...points].reverse())).toEqual(trend(points));
  });
});
