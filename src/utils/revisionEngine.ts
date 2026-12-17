import type { ChapterRecord, RevisionHistoryEntry, RevisionItemRecord } from "../types";
import { getTodayIso } from "./gamification";
import { addDaysToIso, diffCalendarDays } from "./streakEngine";

/**
 * Configurable default spaced-revision intervals in days.
 */
export const DEFAULT_REVISION_INTERVALS = [1, 3, 7, 14, 30] as const;

export function buildNewRevisionItem(params: {
  chapter: ChapterRecord;
  startDateIso?: string;
  intervals?: readonly number[];
}): RevisionItemRecord {
  const intervals = params.intervals ?? DEFAULT_REVISION_INTERVALS;
  const baseDate = params.startDateIso ?? getTodayIso();
  const firstInterval = intervals[0] ?? 1;
  const now = new Date().toISOString();

  return {
    id: `rev-${params.chapter.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subjectId: params.chapter.subjectId,
    chapterId: params.chapter.id,
    chapterTitle: params.chapter.title,
    chapterReferenceStatus: "linked",
    cycleIndex: 0,
    intervalDays: firstInterval,
    nextDueDate: addDaysToIso(baseDate, firstInterval),
    lastCompletedDate: null,
    status: "scheduled",
    history: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Advances a revision item upon actual completion on completedDateIso.
 * Future revision dates are always calculated from the actual completion date.
 */
export function advanceRevisionOnCompletion(params: {
  item: RevisionItemRecord;
  completedDateIso?: string;
  notes?: string;
  intervals?: readonly number[];
}): RevisionItemRecord {
  const intervals = params.intervals ?? DEFAULT_REVISION_INTERVALS;
  const completedDate = params.completedDateIso ?? getTodayIso();
  const now = new Date().toISOString();

  const historyEntry: RevisionHistoryEntry = {
    cycle: params.item.cycleIndex + 1,
    intervalDays: params.item.intervalDays,
    scheduledFor: params.item.nextDueDate,
    completedDate,
    completedAt: now,
    notes: params.notes?.trim() || undefined,
  };

  const nextCycleIndex = params.item.cycleIndex + 1;
  const hasMoreIntervals = nextCycleIndex < intervals.length;

  if (hasMoreIntervals) {
    const nextInterval = intervals[nextCycleIndex];
    return {
      ...params.item,
      cycleIndex: nextCycleIndex,
      intervalDays: nextInterval,
      nextDueDate: addDaysToIso(completedDate, nextInterval),
      lastCompletedDate: completedDate,
      status: "scheduled",
      history: [historyEntry, ...params.item.history],
      updatedAt: now,
    };
  }

  // Completed the 5th (30-day) interval cycle; mark cycle complete & store final completion date
  return {
    ...params.item,
    lastCompletedDate: completedDate,
    status: "completed_cycle",
    history: [historyEntry, ...params.item.history],
    updatedAt: now,
  };
}

export function classifyRevisionSchedule(
  items: RevisionItemRecord[],
  todayIso: string = getTodayIso()
) {
  const overdue: Array<{ item: RevisionItemRecord; daysOverdue: number }> = [];
  const dueToday: RevisionItemRecord[] = [];
  const upcoming: RevisionItemRecord[] = [];
  const completedCycles: RevisionItemRecord[] = [];

  for (const item of items) {
    if (item.status === "completed_cycle") {
      completedCycles.push(item);
      continue;
    }
    const delta = diffCalendarDays(item.nextDueDate, todayIso);
    if (delta > 0) {
      overdue.push({ item, daysOverdue: delta });
    } else if (delta === 0) {
      dueToday.push(item);
    } else {
      upcoming.push(item);
    }
  }

  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue);
  upcoming.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));

  return {
    overdue,
    dueToday,
    upcoming,
    completedCycles,
  };
}
