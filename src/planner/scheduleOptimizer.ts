import type {
  ProposedScheduleBlock,
  StudyTaskRecord,
} from "../types";
import { addDaysToIso, diffCalendarDays } from "../utils/streakEngine";

/**
 * Computes remaining minutes available on a given calendar day after existing confirmed tasks.
 */
export function getDayConfirmedMinutes(
  tasks: StudyTaskRecord[],
  dateIso: string
): number {
  return tasks
    .filter((t) => t.plannedDate === dateIso && t.status === "pending")
    .reduce((sum, t) => sum + Math.max(0, t.plannedMinutes), 0);
}

/**
 * Prevents duplicate task generation against existing pending tasks on the same date & chapter/title.
 */
export function deduplicateProposedBlocks(
  proposed: ProposedScheduleBlock[],
  existingTasks: StudyTaskRecord[]
): ProposedScheduleBlock[] {
  const existingKeys = new Set(
    existingTasks
      .filter((t) => t.status === "pending")
      .map(
        (t) =>
          `${t.plannedDate}::${t.chapterId}::${t.title.trim().toLowerCase()}`
      )
  );
  const seenInBatch = new Set<string>();
  const filtered: ProposedScheduleBlock[] = [];

  for (const b of proposed) {
    const key = `${b.plannedDate}::${b.chapterId}::${b.title.trim().toLowerCase()}`;
    if (existingKeys.has(key) || seenInBatch.has(key)) continue;
    seenInBatch.add(key);
    filtered.push(b);
  }
  return filtered;
}

/**
 * Enforces student's daily available study time budget across proposed blocks,
 * factoring in already-confirmed pending tasks so the student is never overloaded.
 */
export function enforceDailyTimeBudget(params: {
  blocks: ProposedScheduleBlock[];
  existingTasks: StudyTaskRecord[];
  dailyAvailableMinutes: number;
}): ProposedScheduleBlock[] {
  const dayUsed = new Map<string, number>();
  for (const t of params.existingTasks) {
    if (t.status === "pending") {
      dayUsed.set(
        t.plannedDate,
        (dayUsed.get(t.plannedDate) ?? 0) + Math.max(0, t.plannedMinutes)
      );
    }
  }

  const kept: ProposedScheduleBlock[] = [];
  for (const block of params.blocks) {
    const current = dayUsed.get(block.plannedDate) ?? 0;
    const remaining = params.dailyAvailableMinutes - current;
    if (remaining < 10) {
      continue;
    }
    const adjustedMinutes = Math.min(block.plannedMinutes, remaining);
    dayUsed.set(block.plannedDate, current + adjustedMinutes);
    kept.push({
      ...block,
      plannedMinutes: adjustedMinutes,
    });
  }

  return kept;
}

/**
 * Smart missed-task rebalancing (Part 7):
 * - Never deletes historical overdue tasks.
 * - Avoids blindly dumping every overdue task onto tomorrow.
 * - Prioritizes High priority / exam-relevant overdue items first and distributes
 *   rebalanced proposals across today + next 3 days within daily time budgets.
 */
export function buildSmartOverdueRebalanceProposals(params: {
  overdueTasks: StudyTaskRecord[];
  allTasks: StudyTaskRecord[];
  todayIso: string;
  dailyAvailableMinutes: number;
}): ProposedScheduleBlock[] {
  if (params.overdueTasks.length === 0) return [];

  const priorityRank = { High: 0, Medium: 1, Low: 2 };
  const sorted = [...params.overdueTasks].sort((a, b) => {
    const pr = priorityRank[a.priority] - priorityRank[b.priority];
    if (pr !== 0) return pr;
    return a.plannedDate.localeCompare(b.plannedDate);
  });

  // Cap at 4 urgent overdue items redistributed smoothly across upcoming days
  const candidateDates = [
    params.todayIso,
    addDaysToIso(params.todayIso, 1),
    addDaysToIso(params.todayIso, 2),
    addDaysToIso(params.todayIso, 3),
  ];

  const dayLoad = new Map<string, number>();
  for (const d of candidateDates) {
    dayLoad.set(d, getDayConfirmedMinutes(params.allTasks, d));
  }

  const proposals: ProposedScheduleBlock[] = [];
  for (const task of sorted.slice(0, 4)) {
    const daysLate = Math.max(1, diffCalendarDays(task.plannedDate, params.todayIso));
    const chosenDate = candidateDates.find(
      (d) =>
        (dayLoad.get(d) ?? 0) + Math.min(task.plannedMinutes, 40) <=
        params.dailyAvailableMinutes
    );
    if (!chosenDate) continue;

    const plannedMins = Math.min(task.plannedMinutes, 40);
    dayLoad.set(chosenDate, (dayLoad.get(chosenDate) ?? 0) + plannedMins);

    proposals.push({
      tempId: `rebal-${task.id}-${chosenDate}`,
      title: `Catch-up: ${task.title}`,
      subjectId: task.subjectId,
      chapterId: task.chapterId,
      chapterTitle: task.chapterTitle,
      topic: task.topic || task.chapterTitle,
      taskType: task.taskType ?? "Practice",
      plannedDate: chosenDate,
      plannedMinutes: plannedMins,
      priority: task.priority,
      recommendedQuestionCount: task.recommendedQuestionCount,
      difficulty: task.difficulty,
      reason: `Rescheduled from ${task.plannedDate} (${daysLate}d overdue) and slotted without overloading ${chosenDate}. Original historical task remains preserved.`,
      completionCriteria:
        task.completionCriteria || `Complete ${plannedMins}m catch-up block.`,
      accepted: true,
    });
  }

  return deduplicateProposedBlocks(proposals, params.allTasks);
}
