import type {
  ChapterRecord,
  ChapterStatus,
  MissionKey,
  ProgressRecord,
  SubjectId,
  SubjectRecord,
  UserPreferences,
} from "../types";
import { SUBJECTS } from "../data/curriculum";

export const PREFS_STORAGE_KEY = "study_arc_prefs_v1";
export const LEGACY_STORAGE_KEY = "study_arc_v1_state";

export const MILESTONE_XP: Record<MissionKey, number> = {
  concepts: 25,
  ncert: 40,
  pyqs: 60,
};

export const MILESTONE_LABELS: Record<MissionKey, string> = {
  concepts: "Concept Reading",
  ncert: "Practice Exercises",
  pyqs: "Revision Check",
};

export interface RankTier {
  level: number;
  title: string;
  subtitle: string;
  minXp: number;
  nextXp: number | null;
}

export const RANK_TIERS: RankTier[] = [
  { level: 1, title: "Initiate", subtitle: "Command Cadet", minXp: 0, nextXp: 250 },
  { level: 2, title: "Scholar", subtitle: "Arc Specialist", minXp: 250, nextXp: 700 },
  { level: 3, title: "Contender", subtitle: "Vanguard Tactician", minXp: 700, nextXp: 1400 },
  { level: 4, title: "Olympian", subtitle: "Apex Strategist", minXp: 1400, nextXp: 2400 },
  { level: 5, title: "Board Topper", subtitle: "Grand Sovereign", minXp: 2400, nextXp: null },
];

export function getRankForXp(xp: number): RankTier {
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (xp >= RANK_TIERS[i].minXp) {
      return RANK_TIERS[i];
    }
  }
  return RANK_TIERS[0];
}

export interface AchievementBadge {
  id: string;
  title: string;
  criteria: string;
  unlocked: boolean;
  progressLabel: string;
}

export function getAchievements(params: {
  xp: number;
  streakDays: number;
  totalFocusMinutes: number;
  masteredChapters: number;
  readinessPercent: number;
}): AchievementBadge[] {
  return [
    {
      id: "first-spark",
      title: "First Arc Ignited",
      criteria: "Earn your first XP in local DB",
      unlocked: params.xp > 0,
      progressLabel: params.xp > 0 ? "Unlocked" : `${params.xp}/1 XP`,
    },
    {
      id: "deep-focus",
      title: "Chrono Discipline",
      criteria: "Log 60+ total focus minutes",
      unlocked: params.totalFocusMinutes >= 60,
      progressLabel:
        params.totalFocusMinutes >= 60
          ? "Unlocked"
          : `${params.totalFocusMinutes}/60m`,
    },
    {
      id: "streak-holder",
      title: "Momentum Chain",
      criteria: "Reach a 3-day study streak",
      unlocked: params.streakDays >= 3,
      progressLabel:
        params.streakDays >= 3 ? "Unlocked" : `${params.streakDays}/3 days`,
    },
    {
      id: "chapter-master",
      title: "Domain Mastery",
      criteria: "Master 1 syllabus chapter (100%)",
      unlocked: params.masteredChapters >= 1,
      progressLabel:
        params.masteredChapters >= 1
          ? "Unlocked"
          : `${params.masteredChapters}/1 ch`,
    },
    {
      id: "scholar-tier",
      title: "Scholar Ascension",
      criteria: "Reach 250 XP (Scholar Tier)",
      unlocked: params.xp >= 250,
      progressLabel: params.xp >= 250 ? "Unlocked" : `${params.xp}/250 XP`,
    },
    {
      id: "vanguard-arc",
      title: "Halfway Vanguard",
      criteria: "Reach 50% overall board arc",
      unlocked: params.readinessPercent >= 50,
      progressLabel:
        params.readinessPercent >= 50
          ? "Unlocked"
          : `${params.readinessPercent}/50%`,
    },
  ];
}

export function getDefaultBoardExamDate(): string {
  const now = new Date();
  const targetYear = now.getMonth() >= 3 ? now.getFullYear() + 1 : now.getFullYear();
  return `${targetYear}-02-15`;
}

export function toLocalIsoDate(dateInput: Date | string): string {
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function getTodayIso(): string {
  return toLocalIsoDate(new Date());
}

export function getDefaultPreferences(): UserPreferences {
  return {
    dailyGoalMinutes: 120,
    streakMinMinutes: 25,
    boardExamDate: getDefaultBoardExamDate(),
    darkMode: true,
  };
}

export function loadPreferences(): UserPreferences {
  const defaults = getDefaultPreferences();
  if (typeof localStorage === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserPreferences>;
      return {
        dailyGoalMinutes:
          typeof parsed.dailyGoalMinutes === "number" && parsed.dailyGoalMinutes > 0
            ? parsed.dailyGoalMinutes
            : defaults.dailyGoalMinutes,
        streakMinMinutes:
          typeof parsed.streakMinMinutes === "number" && parsed.streakMinMinutes > 0
            ? parsed.streakMinMinutes
            : defaults.streakMinMinutes,
        boardExamDate:
          typeof parsed.boardExamDate === "string" && parsed.boardExamDate
            ? parsed.boardExamDate
            : defaults.boardExamDate,
        darkMode: typeof parsed.darkMode === "boolean" ? parsed.darkMode : defaults.darkMode,
      };
    }

    // Fallback: import preferences from legacy localStorage if present
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Partial<UserPreferences>;
      return {
        dailyGoalMinutes:
          typeof legacy.dailyGoalMinutes === "number" && legacy.dailyGoalMinutes > 0
            ? legacy.dailyGoalMinutes
            : defaults.dailyGoalMinutes,
        streakMinMinutes: defaults.streakMinMinutes,
        boardExamDate:
          typeof legacy.boardExamDate === "string" && legacy.boardExamDate
            ? legacy.boardExamDate
            : defaults.boardExamDate,
        darkMode: typeof legacy.darkMode === "boolean" ? legacy.darkMode : defaults.darkMode,
      };
    }
  } catch {
    // Ignore storage errors
  }
  return defaults;
}

export function savePreferences(prefs: UserPreferences): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

export function resetStoredPreferences(): UserPreferences {
  const defaults = getDefaultPreferences();
  if (typeof localStorage === "undefined") return defaults;
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    localStorage.removeItem(PREFS_STORAGE_KEY);
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(defaults));
  } catch {
    // Ignore storage errors
  }
  return defaults;
}

export function deriveStatusFromPercent(percent: number): ChapterStatus {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  if (clamped === 0) return "Not Started";
  if (clamped < 50) return "Learning";
  if (clamped < 100) return "Practised";
  return "Mastered";
}

export function defaultPercentForStatus(status: ChapterStatus): number {
  switch (status) {
    case "Not Started":
      return 0;
    case "Learning":
      return 33;
    case "Practised":
      return 67;
    case "Mastered":
      return 100;
  }
}

export function getSubjectProgressStats(
  subjectId: SubjectId,
  chapters: ChapterRecord[]
) {
  const subjectChapters = chapters.filter(
    (c) => c.subjectId === subjectId && !c.archived
  );
  const totalChapters = subjectChapters.length;
  if (totalChapters === 0) {
    return {
      totalChapters: 0,
      masteredChapters: 0,
      inProgressChapters: 0,
      percent: 0,
    };
  }

  let sumPercent = 0;
  let masteredChapters = 0;
  let inProgressChapters = 0;

  for (const ch of subjectChapters) {
    const pct = Math.max(0, Math.min(100, Math.round(ch.progressPercent)));
    sumPercent += pct;
    if (ch.status === "Mastered" || pct === 100) {
      masteredChapters += 1;
    } else if (pct > 0 || ch.status !== "Not Started") {
      inProgressChapters += 1;
    }
  }

  return {
    totalChapters,
    masteredChapters,
    inProgressChapters,
    percent: Math.round(sumPercent / totalChapters),
  };
}

export function getOverallReadinessFromChapters(
  subjects: SubjectRecord[],
  chapters: ChapterRecord[]
): number {
  const activeSubjects = subjects.length > 0 ? subjects : SUBJECTS;
  if (activeSubjects.length === 0) return 0;

  // Average across subjects with chapters, or all 6 subjects equally
  const total = activeSubjects.reduce(
    (sum, s) => sum + getSubjectProgressStats(s.id, chapters).percent,
    0
  );
  return Math.round(total / activeSubjects.length);
}

export function getDaysUntilBoardExam(boardExamDate: string): number {
  if (!boardExamDate) return 0;
  const target = new Date(`${boardExamDate}T00:00:00`);
  const today = new Date(`${getTodayIso()}T00:00:00`);
  const diffMs = target.getTime() - today.getTime();
  if (!Number.isFinite(diffMs)) return 0;
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function updateStreakFromProgress(
  progress: Pick<ProgressRecord, "streakDays" | "lastStudyDate">
): { streakDays: number; lastStudyDate: string } {
  const today = getTodayIso();
  if (progress.lastStudyDate === today) {
    return {
      streakDays: Math.max(1, progress.streakDays),
      lastStudyDate: today,
    };
  }
  if (!progress.lastStudyDate) {
    return { streakDays: 1, lastStudyDate: today };
  }
  const prev = new Date(`${progress.lastStudyDate}T00:00:00`);
  const curr = new Date(`${today}T00:00:00`);
  const diffDays = Math.round(
    (curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 1) {
    return { streakDays: progress.streakDays + 1, lastStudyDate: today };
  }
  return { streakDays: 1, lastStudyDate: today };
}
