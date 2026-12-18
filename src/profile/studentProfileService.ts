import type {
  QuestionAttemptRecord,
  RevisionItemRecord,
  StudySessionLog,
  SubjectId,
} from "../types";
import { SUBJECTS } from "../data/curriculum";
import { getTodayIso, toLocalIsoDate } from "../utils/gamification";
import { getLocalWeekRange } from "../utils/streakEngine";

export interface ProfileAvatarPreset {
  id: string;
  label: string;
  accentHex: string;
  secondaryHex: string;
  glyph: "crest" | "star" | "shield" | "prism" | "crown" | "arc";
}

export const PROFILE_AVATAR_PRESETS: ProfileAvatarPreset[] = [
  {
    id: "crest-sky",
    label: "Azure Vanguard",
    accentHex: "#38BDF8",
    secondaryHex: "#3B82F6",
    glyph: "arc",
  },
  {
    id: "crest-violet",
    label: "Astral Tactician",
    accentHex: "#8B5CF6",
    secondaryHex: "#6366F1",
    glyph: "prism",
  },
  {
    id: "crest-gold",
    label: "Sovereign Crest",
    accentHex: "#EAB308",
    secondaryHex: "#F59E0B",
    glyph: "crown",
  },
  {
    id: "crest-teal",
    label: "Quantum Scholar",
    accentHex: "#2DD4BF",
    secondaryHex: "#06B6D4",
    glyph: "crest",
  },
  {
    id: "crest-emerald",
    label: "Logic Sentinel",
    accentHex: "#34D399",
    secondaryHex: "#10B981",
    glyph: "shield",
  },
  {
    id: "crest-rose",
    label: "Crimson Ace",
    accentHex: "#FB7185",
    secondaryHex: "#F43F5E",
    glyph: "star",
  },
];

export function getAvatarPreset(avatarId: string): ProfileAvatarPreset {
  return (
    PROFILE_AVATAR_PRESETS.find((a) => a.id === avatarId) ??
    PROFILE_AVATAR_PRESETS[0]
  );
}

export interface ExtendedProfileAchievement {
  id: string;
  category: "Academic" | "Streak" | "Practice" | "Level" | "Revision";
  title: string;
  criteria: string;
  unlocked: boolean;
  progressLabel: string;
}

export function computeExtendedAchievements(params: {
  academicLevel: number;
  rpgXp: number;
  streakDays: number;
  longestStreakDays: number;
  totalQuestionsAttempted: number;
  overallAccuracyPercent: number | null;
  completedRevisionsCount: number;
  masteredChaptersCount: number;
}): ExtendedProfileAchievement[] {
  const bestStreak = Math.max(params.streakDays, params.longestStreakDays);
  return [
    {
      id: "ach-level-2",
      category: "Level",
      title: "Apprentice Scholar",
      criteria: "Reach Hybrid Academic Level 2 (Apprentice)",
      unlocked: params.academicLevel >= 2,
      progressLabel:
        params.academicLevel >= 2 ? "Unlocked" : `Level ${params.academicLevel}/2`,
    },
    {
      id: "ach-level-3",
      category: "Level",
      title: "Specialist Command",
      criteria: "Pass Level 3 Assessment & reach Academic Specialist",
      unlocked: params.academicLevel >= 3,
      progressLabel:
        params.academicLevel >= 3 ? "Unlocked" : `Level ${params.academicLevel}/3`,
    },
    {
      id: "ach-practice-10",
      category: "Practice",
      title: "Forge Tenfold",
      criteria: "Attempt at least 10 questions in Question Forge",
      unlocked: params.totalQuestionsAttempted >= 10,
      progressLabel:
        params.totalQuestionsAttempted >= 10
          ? "Unlocked"
          : `${params.totalQuestionsAttempted}/10 Qs`,
    },
    {
      id: "ach-practice-acc",
      category: "Academic",
      title: "Precision Analyst",
      criteria: "Hold >= 75% accuracy across >= 12 attempted questions",
      unlocked:
        params.totalQuestionsAttempted >= 12 &&
        (params.overallAccuracyPercent ?? 0) >= 75,
      progressLabel:
        params.totalQuestionsAttempted < 12
          ? `${params.totalQuestionsAttempted}/12 Qs`
          : `${params.overallAccuracyPercent ?? 0}% / 75%`,
    },
    {
      id: "ach-streak-7",
      category: "Streak",
      title: "Seven-Day Cadence",
      criteria: "Sustain a 7-day qualified focus streak",
      unlocked: bestStreak >= 7,
      progressLabel: bestStreak >= 7 ? "Unlocked" : `${bestStreak}/7 days`,
    },
    {
      id: "ach-revision-3",
      category: "Revision",
      title: "Retention Loop",
      criteria: "Complete 3 spaced-repetition revision cycles",
      unlocked: params.completedRevisionsCount >= 3,
      progressLabel:
        params.completedRevisionsCount >= 3
          ? "Unlocked"
          : `${params.completedRevisionsCount}/3 revisions`,
    },
    {
      id: "ach-mastery-3",
      category: "Academic",
      title: "Triple Chapter Mastery",
      criteria: "Master 3 syllabus chapters (100%)",
      unlocked: params.masteredChaptersCount >= 3,
      progressLabel:
        params.masteredChaptersCount >= 3
          ? "Unlocked"
          : `${params.masteredChaptersCount}/3 ch`,
    },
    {
      id: "ach-xp-500",
      category: "Streak",
      title: "Vanguard Momentum",
      criteria: "Accumulate 500 RPG XP from verified study actions",
      unlocked: params.rpgXp >= 500,
      progressLabel: params.rpgXp >= 500 ? "Unlocked" : `${params.rpgXp}/500 XP`,
    },
  ];
}

export function computeWeeklyConsistencyDays(
  sessions: StudySessionLog[],
  attempts: QuestionAttemptRecord[],
  revisions: RevisionItemRecord[],
  todayIso: string = getTodayIso()
): { activeDays: number; totalDays: 7; percent: number } {
  const { weekStartIso, weekEndIso } = getLocalWeekRange(todayIso);
  const activeDates = new Set<string>();

  for (const s of sessions) {
    const d = toLocalIsoDate(s.completedAt);
    if (d >= weekStartIso && d <= weekEndIso && s.minutes > 0) {
      activeDates.add(d);
    }
  }
  for (const a of attempts) {
    const d = toLocalIsoDate(a.attemptedAt);
    if (d >= weekStartIso && d <= weekEndIso) {
      activeDates.add(d);
    }
  }
  for (const r of revisions) {
    for (const h of r.history) {
      if (h.completedDate >= weekStartIso && h.completedDate <= weekEndIso) {
        activeDates.add(h.completedDate);
      }
    }
  }

  return {
    activeDays: activeDates.size,
    totalDays: 7,
    percent: Math.round((activeDates.size / 7) * 100),
  };
}

export function validateConfiguredSubjects(list: SubjectId[]): SubjectId[] {
  const valid = new Set(SUBJECTS.map((s) => s.id));
  const cleaned = list.filter((id) => valid.has(id));
  return cleaned.length > 0 ? cleaned : SUBJECTS.map((s) => s.id);
}
