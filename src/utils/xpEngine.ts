import type { FocusMode, TaskPriority } from "../types";

/**
 * Central configurable XP reward rules for Phase 3 Study Arc.
 * All XP awards across focus sessions, missions, planner tasks, revisions, and goals
 * read from this single service.
 */
export const REWARD_RULES = {
  focusPomodoro25Xp: 25,
  focusDeep50Xp: 55,
  focusCustomXpPerMinute: 1,
  focusMinimumXp: 10,
  taskPriorityXp: {
    Low: 15,
    Medium: 25,
    High: 40,
  } satisfies Record<TaskPriority, number>,
  revisionCompleteXp: 30,
  dailyStudyGoalXp: 50,
  weeklyStudyGoalXp: 150,
  weeklyGoalDaysMultiplier: 5, // Weekly target = dailyGoalMinutes * 5
  questionPracticeCorrectXp: 8,
  diagnosticPassXp: 40,
  levelAssessmentPassXp: 100,
} as const;

export function calculateFocusSessionXp(params: {
  minutes: number;
  mode?: FocusMode;
}): number {
  const mins = Math.max(0, Math.round(params.minutes));
  if (mins <= 0) return 0;
  if (params.mode === "short_break" || params.mode === "long_break") return 0;
  if (params.mode === "pomodoro" && mins === 25) {
    return REWARD_RULES.focusPomodoro25Xp;
  }
  if (params.mode === "deep" && mins === 50) {
    return REWARD_RULES.focusDeep50Xp;
  }
  // If custom mode hits exact 25m or 50m milestone, use standard tier reward; else 1 XP/min (min 10)
  if (mins === 25) return REWARD_RULES.focusPomodoro25Xp;
  if (mins === 50) return REWARD_RULES.focusDeep50Xp;
  return Math.max(
    REWARD_RULES.focusMinimumXp,
    mins * REWARD_RULES.focusCustomXpPerMinute
  );
}

export function calculateTaskCompletionXp(priority: TaskPriority): number {
  return REWARD_RULES.taskPriorityXp[priority] ?? REWARD_RULES.taskPriorityXp.Medium;
}

export interface PlayerLevelInfo {
  level: number;
  currentLevelMinXp: number;
  nextLevelMinXp: number;
  xpIntoLevel: number;
  xpNeededForNext: number;
  progressPercent: number;
}

export function xpRequiredForLevel(level: number): number {
  if (level <= 1) return 0;
  const n = level - 1;
  return 25 * n * (n + 3); // L1:0, L2:100, L3:250, L4:450, L5:700, L6:1000, ...
}

export function getPlayerLevelInfo(xp: number): PlayerLevelInfo {
  const safeXp = Math.max(0, Math.floor(xp));
  let level = 1;
  while (safeXp >= xpRequiredForLevel(level + 1)) {
    level += 1;
  }
  const currentLevelMinXp = xpRequiredForLevel(level);
  const nextLevelMinXp = xpRequiredForLevel(level + 1);
  const span = Math.max(1, nextLevelMinXp - currentLevelMinXp);
  const xpIntoLevel = safeXp - currentLevelMinXp;
  const xpNeededForNext = Math.max(0, nextLevelMinXp - safeXp);
  const progressPercent = Math.min(100, Math.round((xpIntoLevel / span) * 100));

  return {
    level,
    currentLevelMinXp,
    nextLevelMinXp,
    xpIntoLevel,
    xpNeededForNext,
    progressPercent,
  };
}
