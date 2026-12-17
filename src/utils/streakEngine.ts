import type { StudySessionLog } from "../types";
import { getTodayIso, toLocalIsoDate } from "./gamification";

export const DEFAULT_STREAK_MIN_MINUTES = 25;

/**
 * Pure calendar arithmetic on YYYY-MM-DD strings using UTC noon to avoid DST/midnight drift.
 */
export function addDaysToIso(isoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month, day + deltaDays, 12, 0, 0));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromIso);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toIso);
  if (!m1 || !m2) return 0;
  const d1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]), 12);
  const d2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]), 12);
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
}

/**
 * Returns local Monday..Sunday date range for the week containing referenceIso.
 */
export function getLocalWeekRange(referenceIso: string = getTodayIso()): {
  weekStartIso: string;
  weekEndIso: string;
  days: string[];
} {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(referenceIso);
  const ref = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date();
  const dayOfWeek = ref.getDay(); // 0=Sun..6=Sat
  const offsetFromMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const weekStartIso = addDaysToIso(toLocalIsoDate(ref), offsetFromMonday);
  const days = Array.from({ length: 7 }, (_, i) => addDaysToIso(weekStartIso, i));
  return {
    weekStartIso,
    weekEndIso: days[6],
    days,
  };
}

export interface StreakCalculationResult {
  currentStreak: number;
  longestStreak: number;
  todayMinutes: number;
  todayQualified: boolean;
  lastQualifiedDate: string | null;
  dailyMinutesByDate: Map<string, number>;
  qualifyingDates: Set<string>;
}

/**
 * Deterministic streak calculation strictly from completed studySessions grouped by local date.
 * - Counts a day only when total focus minutes >= minDailyMinutes.
 * - Never increments multiple times on the same calendar day.
 * - Resets currentStreak to 0 if at least one full calendar day was missed before today.
 * - Never fabricates historical days.
 */
export function calculateStudyStreak(params: {
  sessions: StudySessionLog[];
  minDailyMinutes?: number;
  todayIso?: string;
  previousLongestStreak?: number;
}): StreakCalculationResult {
  const minDailyMinutes = Math.max(
    1,
    Math.round(params.minDailyMinutes ?? DEFAULT_STREAK_MIN_MINUTES)
  );
  const todayIso = params.todayIso ?? getTodayIso();

  const dailyMinutesByDate = new Map<string, number>();
  for (const s of params.sessions) {
    if (!s || typeof s.minutes !== "number" || s.minutes <= 0) continue;
    const localDay = toLocalIsoDate(s.completedAt);
    if (!localDay || localDay > todayIso) continue;
    dailyMinutesByDate.set(
      localDay,
      (dailyMinutesByDate.get(localDay) ?? 0) + Math.round(s.minutes)
    );
  }

  const qualifyingDates = new Set<string>();
  for (const [iso, mins] of dailyMinutesByDate.entries()) {
    if (mins >= minDailyMinutes) {
      qualifyingDates.add(iso);
    }
  }

  const sortedQualifying = [...qualifyingDates].sort();

  // Compute longest consecutive streak across real qualifying dates
  let computedLongest = 0;
  let run = 0;
  for (let i = 0; i < sortedQualifying.length; i++) {
    if (i === 0) {
      run = 1;
    } else if (diffCalendarDays(sortedQualifying[i - 1], sortedQualifying[i]) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > computedLongest) computedLongest = run;
  }

  // Compute current streak anchored at today (if qualified) or yesterday (grace before today ends)
  const yesterdayIso = addDaysToIso(todayIso, -1);
  let currentStreak = 0;
  let cursor: string | null = qualifyingDates.has(todayIso)
    ? todayIso
    : qualifyingDates.has(yesterdayIso)
      ? yesterdayIso
      : null;

  while (cursor && qualifyingDates.has(cursor)) {
    currentStreak += 1;
    cursor = addDaysToIso(cursor, -1);
  }

  const todayMinutes = dailyMinutesByDate.get(todayIso) ?? 0;
  const todayQualified = qualifyingDates.has(todayIso);
  const lastQualifiedDate =
    sortedQualifying.length > 0
      ? sortedQualifying[sortedQualifying.length - 1]
      : null;

  return {
    currentStreak,
    longestStreak: Math.max(
      computedLongest,
      currentStreak,
      params.previousLongestStreak ?? 0
    ),
    todayMinutes,
    todayQualified,
    lastQualifiedDate,
    dailyMinutesByDate,
    qualifyingDates,
  };
}

export function getWeeklyFocusMinutes(
  sessions: StudySessionLog[],
  referenceIso: string = getTodayIso()
): {
  weekStartIso: string;
  weekEndIso: string;
  totalMinutes: number;
  dailyBreakdown: Array<{ iso: string; label: string; minutes: number; isToday: boolean }>;
} {
  const { weekStartIso, weekEndIso, days } = getLocalWeekRange(referenceIso);
  const map = new Map<string, number>();
  for (const s of sessions) {
    const iso = toLocalIsoDate(s.completedAt);
    if (iso >= weekStartIso && iso <= weekEndIso) {
      map.set(iso, (map.get(iso) ?? 0) + Math.max(0, Math.round(s.minutes)));
    }
  }

  const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dailyBreakdown = days.map((iso, idx) => ({
    iso,
    label: dayLabels[idx],
    minutes: map.get(iso) ?? 0,
    isToday: iso === referenceIso,
  }));

  const totalMinutes = dailyBreakdown.reduce((sum, d) => sum + d.minutes, 0);
  return {
    weekStartIso,
    weekEndIso,
    totalMinutes,
    dailyBreakdown,
  };
}
