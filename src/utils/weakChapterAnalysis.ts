import type {
  ChapterRecord,
  PracticeLogRecord,
  RevisionItemRecord,
  StudySessionLog,
} from "../types";
import { getTodayIso, toLocalIsoDate } from "./gamification";
import { diffCalendarDays } from "./streakEngine";

export type ChapterPerformanceBucket =
  | "insufficient_data"
  | "strong"
  | "needs_practice"
  | "needs_revision";

export interface ChapterAnalysis {
  chapter: ChapterRecord;
  bucket: ChapterPerformanceBucket;
  practiceAttempts: number;
  practiceAccuracyPercent: number | null; // null when no real practice logs exist
  focusMinutes: number;
  lastRevisionDate: string | null;
  daysSinceLastRevision: number | null;
  overdueRevisionDays: number;
  reasons: string[];
  priorityScore: number; // higher = more urgent attention
}

export interface WeakChapterReport {
  strongChapters: ChapterAnalysis[];
  needsPractice: ChapterAnalysis[];
  needsRevision: ChapterAnalysis[];
  insufficientData: ChapterAnalysis[];
  priorityRecommendations: ChapterAnalysis[];
}

export function analyzeChaptersPerformance(params: {
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  todayIso?: string;
}): WeakChapterReport {
  const todayIso = params.todayIso ?? getTodayIso();

  const focusMinutesByChapter = new Map<string, number>();
  for (const s of params.sessions) {
    if (s.chapterId && s.chapterId !== "unavailable") {
      focusMinutesByChapter.set(
        s.chapterId,
        (focusMinutesByChapter.get(s.chapterId) ?? 0) + s.minutes
      );
    }
  }

  const practiceByChapter = new Map<
    string,
    { correct: number; total: number; attempts: number }
  >();
  for (const p of params.practiceLogs) {
    if (!p.chapterId || p.totalCount <= 0) continue;
    const prev = practiceByChapter.get(p.chapterId) ?? {
      correct: 0,
      total: 0,
      attempts: 0,
    };
    practiceByChapter.set(p.chapterId, {
      correct: prev.correct + Math.max(0, p.correctCount),
      total: prev.total + Math.max(0, p.totalCount),
      attempts: prev.attempts + 1,
    });
  }

  const revisionsByChapter = new Map<string, RevisionItemRecord[]>();
  for (const rev of params.revisions) {
    if (!rev.chapterId || rev.chapterId === "unavailable") continue;
    const list = revisionsByChapter.get(rev.chapterId) ?? [];
    list.push(rev);
    revisionsByChapter.set(rev.chapterId, list);
  }

  const strongChapters: ChapterAnalysis[] = [];
  const needsPractice: ChapterAnalysis[] = [];
  const needsRevision: ChapterAnalysis[] = [];
  const insufficientData: ChapterAnalysis[] = [];

  for (const chapter of params.chapters) {
    const focusMinutes = focusMinutesByChapter.get(chapter.id) ?? 0;
    const practice = practiceByChapter.get(chapter.id);
    const practiceAttempts = practice?.attempts ?? 0;
    const practiceAccuracyPercent =
      practice && practice.total > 0
        ? Math.round((practice.correct / practice.total) * 100)
        : null;

    const chRevs = revisionsByChapter.get(chapter.id) ?? [];
    let lastRevisionDate: string | null = null;
    let overdueRevisionDays = 0;

    for (const rev of chRevs) {
      if (
        rev.lastCompletedDate &&
        (!lastRevisionDate || rev.lastCompletedDate > lastRevisionDate)
      ) {
        lastRevisionDate = rev.lastCompletedDate;
      }
      if (rev.status === "scheduled") {
        const overdue = diffCalendarDays(rev.nextDueDate, todayIso);
        if (overdue > overdueRevisionDays) {
          overdueRevisionDays = overdue;
        }
      }
    }

    const daysSinceLastRevision = lastRevisionDate
      ? Math.max(0, diffCalendarDays(lastRevisionDate, todayIso))
      : null;

    const hasRealActivity =
      !chapter.isPlaceholder ||
      chapter.progressPercent > 0 ||
      chapter.status !== "Not Started" ||
      focusMinutes > 0 ||
      practiceAttempts > 0 ||
      chRevs.length > 0;

    const reasons: string[] = [];
    let bucket: ChapterPerformanceBucket;
    let priorityScore = 0;

    if (!hasRealActivity) {
      bucket = "insufficient_data";
      reasons.push("Not enough data yet");
    } else if (overdueRevisionDays > 0) {
      bucket = "needs_revision";
      reasons.push(
        `Revision overdue by ${overdueRevisionDays} ${overdueRevisionDays === 1 ? "day" : "days"}`
      );
      priorityScore = 80 + Math.min(40, overdueRevisionDays * 5);
    } else if (daysSinceLastRevision !== null && daysSinceLastRevision >= 14) {
      bucket = "needs_revision";
      reasons.push(`${daysSinceLastRevision} days since last revision`);
      priorityScore = 65 + Math.min(30, daysSinceLastRevision);
    } else if (
      practiceAccuracyPercent !== null &&
      practiceAccuracyPercent < 70
    ) {
      bucket = "needs_practice";
      reasons.push(`Practice accuracy ${practiceAccuracyPercent}%`);
      priorityScore = 75 + (70 - practiceAccuracyPercent);
    } else if (
      chapter.status !== "Mastered" &&
      chapter.progressPercent < 75
    ) {
      bucket = "needs_practice";
      reasons.push(`${chapter.status} · ${chapter.progressPercent}% complete`);
      priorityScore = 50 + Math.round((100 - chapter.progressPercent) / 2);
    } else if (
      chapter.status === "Mastered" &&
      (daysSinceLastRevision === null || daysSinceLastRevision < 14) &&
      (practiceAccuracyPercent === null || practiceAccuracyPercent >= 75)
    ) {
      bucket = "strong";
      reasons.push("Mastered with strong readiness");
      if (practiceAccuracyPercent !== null) {
        reasons.push(`Practice accuracy ${practiceAccuracyPercent}%`);
      }
      priorityScore = 10;
    } else if (
      chapter.progressPercent >= 75 &&
      (practiceAccuracyPercent === null || practiceAccuracyPercent >= 70)
    ) {
      bucket = "strong";
      reasons.push(`${chapter.status} · ${chapter.progressPercent}% complete`);
      priorityScore = 15;
    } else {
      bucket = "needs_practice";
      reasons.push(`${chapter.status} · ${chapter.progressPercent}% complete`);
      priorityScore = 40;
    }

    if (
      bucket === "needs_practice" &&
      chapter.status === "Not Started" &&
      focusMinutes === 0 &&
      practiceAttempts === 0 &&
      chRevs.length === 0 &&
      chapter.isPlaceholder
    ) {
      // Safeguard if somehow reached
      bucket = "insufficient_data";
      reasons.splice(0, reasons.length, "Not enough data yet");
    }

    const analysis: ChapterAnalysis = {
      chapter,
      bucket,
      practiceAttempts,
      practiceAccuracyPercent,
      focusMinutes,
      lastRevisionDate: lastRevisionDate ? toLocalIsoDate(lastRevisionDate) || lastRevisionDate : null,
      daysSinceLastRevision,
      overdueRevisionDays,
      reasons,
      priorityScore,
    };

    if (bucket === "strong") strongChapters.push(analysis);
    else if (bucket === "needs_revision") needsRevision.push(analysis);
    else if (bucket === "needs_practice") needsPractice.push(analysis);
    else insufficientData.push(analysis);
  }

  needsRevision.sort((a, b) => b.priorityScore - a.priorityScore);
  needsPractice.sort((a, b) => b.priorityScore - a.priorityScore);
  strongChapters.sort((a, b) => b.chapter.progressPercent - a.chapter.progressPercent);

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
