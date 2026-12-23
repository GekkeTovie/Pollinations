export interface Stats {
  played: number;
  best: number;
  totalScore: number;
  streak: number;
  bestStreak: number;
  lastPlayed: string | null;
  lastScore: number | null;
  /** UTC date keys already counted, capped to the most recent 60. */
  recentDates: string[];
}

export const EMPTY_STATS: Stats = {
  played: 0,
  best: 0,
  totalScore: 0,
  streak: 0,
  bestStreak: 0,
  lastPlayed: null,
  lastScore: null,
  recentDates: [],
};

export function isPreviousUtcDay(previousKey: string, currentKey: string): boolean {
  const prev = Date.parse(`${previousKey}T00:00:00Z`);
  const curr = Date.parse(`${currentKey}T00:00:00Z`);
  if (!Number.isFinite(prev) || !Number.isFinite(curr)) return false;
  return curr - prev === 86_400_000;
}

/** Record one finished day. Calling it twice for the same date changes nothing. */
export function recordResult(stats: Stats, dateKey: string, score: number): Stats {
  if (stats.recentDates.includes(dateKey)) return stats;
  const continues = stats.lastPlayed !== null && isPreviousUtcDay(stats.lastPlayed, dateKey);
  const streak = continues ? stats.streak + 1 : 1;
  const clean = Math.max(0, Math.round(score));
  return {
    played: stats.played + 1,
    best: Math.max(stats.best, clean),
    totalScore: stats.totalScore + clean,
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    lastPlayed: dateKey,
    lastScore: clean,
    recentDates: [...stats.recentDates, dateKey].slice(-60),
  };
}

export function averageScore(stats: Stats): number {
  if (stats.played <= 0) return 0;
  return Math.round(stats.totalScore / stats.played);
}
