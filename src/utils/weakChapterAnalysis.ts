import type {
  ChapterRecord,
  PracticeLogRecord,
  RevisionItemRecord,
  StudySessionLog,
} from "../types";
import { getTodayIso } from "./gamification";
import { computeChaptersMastery } from "../academic/masteryEngine";

export type ChapterPerformanceBucket =
  | "insufficient_data"
  | "strong"
  | "needs_practice"
  | "needs_revision";

export interface ChapterAnalysis {
  chapter: ChapterRecord;
  bucket: ChapterPerformanceBucket;
  practiceAttempts: number;
  practiceAccuracyPercent: number | null;
  masteryScore: number | null;
  focusMinutes: number;
  lastRevisionDate: string | null;
  daysSinceLastRevision: number | null;
  overdueRevisionDays: number;
  reasons: string[];
  priorityScore: number;
}

export interface WeakChapterReport {
  strongChapters: ChapterAnalysis[];
  needsPractice: ChapterAnalysis[];
  needsRevision: ChapterAnalysis[];
  insufficientData: ChapterAnalysis[];
  priorityRecommendations: ChapterAnalysis[];
}

/**
 * Delegates directly to the central mastery engine (`computeChaptersMastery`)
 * so no duplicate chapter mastery calculation exists.
 */
export function analyzeChaptersPerformance(params: {
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  todayIso?: string;
}): WeakChapterReport {
  const masteryMap = computeChaptersMastery({
    chapters: params.chapters,
    sessions: params.sessions,
    revisions: params.revisions,
    practiceLogs: params.practiceLogs,
    questionAttempts: [],
    assessmentResults: [],
    mistakes: [],
    todayIso: params.todayIso ?? getTodayIso(),
  });

  const strongChapters: ChapterAnalysis[] = [];
  const needsPractice: ChapterAnalysis[] = [];
  const needsRevision: ChapterAnalysis[] = [];
  const insufficientData: ChapterAnalysis[] = [];

  for (const ev of masteryMap.values()) {
    const analysis: ChapterAnalysis = {
      chapter: ev.chapter,
      bucket: ev.bucket,
      practiceAttempts: ev.totalQuestionsAttempted,
      practiceAccuracyPercent: ev.rawAccuracyPercent,
      masteryScore: ev.masteryScore,
      focusMinutes: ev.focusMinutes,
      lastRevisionDate: ev.lastRevisionDate,
      daysSinceLastRevision: ev.daysSinceLastRevision,
      overdueRevisionDays: ev.overdueRevisionDays,
      reasons: ev.reasons,
      priorityScore: ev.priorityScore,
    };

    if (ev.bucket === "strong") strongChapters.push(analysis);
    else if (ev.bucket === "needs_revision") needsRevision.push(analysis);
    else if (ev.bucket === "needs_practice") needsPractice.push(analysis);
    else insufficientData.push(analysis);
  }

  needsRevision.sort((a, b) => b.priorityScore - a.priorityScore);
  needsPractice.sort((a, b) => b.priorityScore - a.priorityScore);
  strongChapters.sort(
    (a, b) => b.chapter.progressPercent - a.chapter.progressPercent
  );

  const priorityRecommendations = [...needsRevision, ...needsPractice].sort(
    (a, b) => b.priorityScore - a.priorityScore
  );

  return {
    strongChapters,
    needsPractice,
    needsRevision,
    insufficientData,
    priorityRecommendations,
  };
}
