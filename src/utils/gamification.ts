import { CHAPTERS, SUBJECTS } from "../data/curriculum";
import type {
  ChapterMilestones,
  MilestoneKey,
  StudyArcState,
  SubjectId,
} from "../types";

export const STORAGE_KEY = "study_arc_v1_state";

export const MILESTONE_XP: Record<MilestoneKey, number> = {
  concepts: 25,
  ncert: 40,
  pyqs: 60,
};

export const MILESTONE_LABELS: Record<MilestoneKey, string> = {
  concepts: "Concepts & Notes",
  ncert: "NCERT Exercises",
  pyqs: "Board PYQs",
};

export interface RankTier {
  title: string;
  minXp: number;
  nextXp: number | null;
}

const RANK_TIERS: RankTier[] = [
  { title: "Initiate", minXp: 0, nextXp: 250 },
  { title: "Scholar", minXp: 250, nextXp: 700 },
  { title: "Contender", minXp: 700, nextXp: 1400 },
  { title: "Olympian", minXp: 1400, nextXp: 2400 },
  { title: "Board Topper", minXp: 2400, nextXp: null },
];

export function getRankForXp(xp: number): RankTier {
  for (let i = RANK_TIERS.length - 1; i >= 0; i--) {
    if (xp >= RANK_TIERS[i].minXp) {
      return RANK_TIERS[i];
    }
  }
  return RANK_TIERS[0];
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

export function createEmptyState(darkMode = false): StudyArcState {
  const emptyProgress: Record<string, ChapterMilestones> = {};
  for (const ch of CHAPTERS) {
    emptyProgress[ch.id] = { concepts: false, ncert: false, pyqs: false };
  }
  return {
    xp: 0,
    streakDays: 0,
    lastStudyDate: null,
    dailyGoalMinutes: 120,
    boardExamDate: getDefaultBoardExamDate(),
    darkMode,
    isDemoSeeded: false,
    progress: emptyProgress,
    sessions: [],
    activities: [],
  };
}

export function getInitialState(): StudyArcState {
  const defaultProgress: Record<string, ChapterMilestones> = {};
  for (const ch of CHAPTERS) {
    defaultProgress[ch.id] = { concepts: false, ncert: false, pyqs: false };
  }

  // Seeded demo progress: 25 + 40 (Physics ch1) + 25 (Chem ch1) + 25 (Math ch1) + 50 (Focus 25m) = 165 XP
  defaultProgress["phy-1"] = { concepts: true, ncert: true, pyqs: false };
  defaultProgress["chem-1"] = { concepts: true, ncert: false, pyqs: false };
  defaultProgress["math-1"] = { concepts: true, ncert: false, pyqs: false };

  const baseState: StudyArcState = {
    xp: 165,
    streakDays: 1,
    lastStudyDate: getTodayIso(),
    dailyGoalMinutes: 120,
    boardExamDate: getDefaultBoardExamDate(),
    darkMode: false,
    isDemoSeeded: true,
    progress: defaultProgress,
    sessions: [
      {
        id: "seed-session-1",
        subjectId: "physics",
        chapterId: "phy-1",
        chapterTitle: "Electric Charges, Fields & Gauss's Law",
        minutes: 25,
        xpEarned: 50,
        notes: "Demo session: Gauss's law spherical shell derivation and 4 NCERT numericals.",
        completedAt: new Date(Date.now() - 3600 * 1000 * 1).toISOString(),
      },
    ],
    activities: [
      {
        id: "seed-act-1",
        label: "Demo · Physics · NCERT Exercises",
        detail: "Electric Charges, Fields & Gauss's Law",
        xp: 40,
        timestamp: new Date(Date.now() - 3600 * 1000 * 1).toISOString(),
      },
      {
        id: "seed-act-2",
        label: "Demo · Focus Block Completed",
        detail: "25m · Electric Charges, Fields & Gauss's Law",
        xp: 50,
        timestamp: new Date(Date.now() - 3600 * 1000 * 2).toISOString(),
      },
      {
        id: "seed-act-3",
        label: "Demo · Physics · Concepts & Notes",
        detail: "Electric Charges, Fields & Gauss's Law",
        xp: 25,
        timestamp: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
      },
      {
        id: "seed-act-4",
        label: "Demo · Chemistry · Concepts & Notes",
        detail: "Solutions & Colligative Properties",
        xp: 25,
        timestamp: new Date(Date.now() - 3600 * 1000 * 4).toISOString(),
      },
      {
        id: "seed-act-5",
        label: "Demo · Maths · Concepts & Notes",
        detail: "Relations, Functions & Inverse Trigonometry",
        xp: 25,
        timestamp: new Date(Date.now() - 3600 * 1000 * 5).toISOString(),
      },
    ],
  };

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return baseState;
    const parsed = JSON.parse(raw) as Partial<StudyArcState>;
    const mergedProgress = { ...defaultProgress, ...(parsed.progress ?? {}) };
    return {
      ...baseState,
      ...parsed,
      isDemoSeeded:
        typeof parsed.isDemoSeeded === "boolean" ? parsed.isDemoSeeded : false,
      progress: mergedProgress,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : baseState.sessions,
      activities: Array.isArray(parsed.activities) ? parsed.activities : baseState.activities,
    };
  } catch {
    return baseState;
  }
}

export function getChapterMasteryPercent(m: ChapterMilestones | undefined): number {
  if (!m) return 0;
  let count = 0;
  if (m.concepts) count += 1;
  if (m.ncert) count += 1;
  if (m.pyqs) count += 1;
  return Math.round((count / 3) * 100);
}

export function getSubjectStats(
  subjectId: SubjectId,
  progress: Record<string, ChapterMilestones>
) {
  const chapters = CHAPTERS.filter((c) => c.subjectId === subjectId);
  const totalMilestones = chapters.length * 3;
  let completedMilestones = 0;
  let masteredChapters = 0;

  for (const ch of chapters) {
    const m = progress[ch.id];
    const doneCount =
      (m?.concepts ? 1 : 0) + (m?.ncert ? 1 : 0) + (m?.pyqs ? 1 : 0);
    completedMilestones += doneCount;
    if (doneCount === 3) masteredChapters += 1;
  }

  const percent =
    totalMilestones === 0
      ? 0
      : Math.round((completedMilestones / totalMilestones) * 100);

  return {
    totalChapters: chapters.length,
    masteredChapters,
    completedMilestones,
    totalMilestones,
    percent,
  };
}

export function getOverallReadiness(progress: Record<string, ChapterMilestones>): number {
  let completed = 0;
  let total = 0;
  for (const s of SUBJECTS) {
    const stats = getSubjectStats(s.id, progress);
    completed += stats.completedMilestones;
    total += stats.totalMilestones;
  }
  return total === 0 ? 0 : Math.round((completed / total) * 100);
}

export function getDaysUntilBoardExam(boardExamDate: string): number {
  if (!boardExamDate) return 0;
  const target = new Date(`${boardExamDate}T00:00:00`);
  const today = new Date(`${getTodayIso()}T00:00:00`);
  const diffMs = target.getTime() - today.getTime();
  if (!Number.isFinite(diffMs)) return 0;
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export function updateStreakState(state: StudyArcState): {
  streakDays: number;
  lastStudyDate: string;
} {
  const today = getTodayIso();
  if (state.lastStudyDate === today) {
    return { streakDays: Math.max(1, state.streakDays), lastStudyDate: today };
  }
  if (!state.lastStudyDate) {
    return { streakDays: 1, lastStudyDate: today };
  }
  const prev = new Date(`${state.lastStudyDate}T00:00:00`);
  const curr = new Date(`${today}T00:00:00`);
  const diffDays = Math.round(
    (curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays === 1) {
    return { streakDays: state.streakDays + 1, lastStudyDate: today };
  }
  return { streakDays: 1, lastStudyDate: today };
}
