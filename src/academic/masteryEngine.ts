import type {
  AdaptiveChapterState,
  AssessmentResultRecord,
  ChapterRecord,
  MistakeRecord,
  PracticeLogRecord,
  QuestionAttemptRecord,
  QuestionDifficulty,
  RevisionItemRecord,
  StudySessionLog,
} from "../types";
import { getTodayIso, toLocalIsoDate } from "../utils/gamification";
import { diffCalendarDays } from "../utils/streakEngine";
import type { ChapterPrerequisiteEvaluation } from "./prerequisiteEngine";

export type MasteryConfidence = "insufficient_data" | "low" | "moderate" | "high";

export type ChapterPerformanceBucket =
  | "insufficient_data"
  | "strong"
  | "needs_practice"
  | "needs_revision";

export interface ChapterMasteryEvidence {
  chapter: ChapterRecord;
  adaptiveState: AdaptiveChapterState;
  bucket: ChapterPerformanceBucket;
  masteryScore: number | null; // null when no question/assessment evidence exists
  rawAccuracyPercent: number | null;
  confidence: MasteryConfidence;
  confidenceReason: string;
  hasSufficientEvidence: boolean;
  totalQuestionsAttempted: number;
  difficultyBreakdown: Record<QuestionDifficulty, { attempted: number; correct: number }>;
  assessmentAveragePercent: number | null;
  assessmentCount: number;
  focusMinutes: number;
  mistakeCount: number;
  uncorrectedMistakeCount: number;
  weakTopics: string[];
  lastPracticeDate: string | null;
  daysSinceLastPractice: number | null;
  lastRevisionDate: string | null;
  daysSinceLastRevision: number | null;
  overdueRevisionDays: number;
  revisionDueToday: boolean;
  revisionUnderstandScore: number | null;
  reasons: string[];
  priorityScore: number;
  importanceLabel: string;
}

const DIFFICULTY_WEIGHT: Record<QuestionDifficulty, number> = {
  Easy: 0.85,
  Medium: 1.0,
  Hard: 1.15,
  "Board Level": 1.25,
};

export function computeChaptersMastery(params: {
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  questionAttempts: QuestionAttemptRecord[];
  assessmentResults: AssessmentResultRecord[];
  mistakes: MistakeRecord[];
  prerequisiteMap?: Map<string, ChapterPrerequisiteEvaluation>;
  todayIso?: string;
}): Map<string, ChapterMasteryEvidence> {
  const todayIso = params.todayIso ?? getTodayIso();

  const focusMinutesByChapter = new Map<string, number>();
  for (const s of params.sessions) {
    if (s.chapterId && s.chapterId !== "unavailable") {
      focusMinutesByChapter.set(
        s.chapterId,
        (focusMinutesByChapter.get(s.chapterId) ?? 0) + Math.max(0, s.minutes)
      );
    }
  }

  const practiceLogsByChapter = new Map<string, PracticeLogRecord[]>();
  for (const p of params.practiceLogs) {
    if (!p.chapterId || p.totalCount <= 0) continue;
    const list = practiceLogsByChapter.get(p.chapterId) ?? [];
    list.push(p);
    practiceLogsByChapter.set(p.chapterId, list);
  }

  const attemptsByChapter = new Map<string, QuestionAttemptRecord[]>();
  for (const a of params.questionAttempts) {
    if (!a.chapterId || a.chapterId === "unavailable") continue;
    const list = attemptsByChapter.get(a.chapterId) ?? [];
    list.push(a);
    attemptsByChapter.set(a.chapterId, list);
  }

  const assessmentsByChapter = new Map<string, AssessmentResultRecord[]>();
  for (const r of params.assessmentResults) {
    const targetId = r.chapterId ?? r.prerequisiteChapterId;
    if (!targetId) continue;
    const list = assessmentsByChapter.get(targetId) ?? [];
    list.push(r);
    assessmentsByChapter.set(targetId, list);
  }

  const mistakesByChapter = new Map<string, MistakeRecord[]>();
  for (const m of params.mistakes) {
    if (!m.chapterId) continue;
    const list = mistakesByChapter.get(m.chapterId) ?? [];
    list.push(m);
    mistakesByChapter.set(m.chapterId, list);
  }

  const revisionsByChapter = new Map<string, RevisionItemRecord[]>();
  for (const rev of params.revisions) {
    if (!rev.chapterId || rev.chapterId === "unavailable") continue;
    const list = revisionsByChapter.get(rev.chapterId) ?? [];
    list.push(rev);
    revisionsByChapter.set(rev.chapterId, list);
  }

  const result = new Map<string, ChapterMasteryEvidence>();

  for (const chapter of params.chapters) {
    const focusMinutes = focusMinutesByChapter.get(chapter.id) ?? 0;
    const chLogs = practiceLogsByChapter.get(chapter.id) ?? [];
    const chAttempts = attemptsByChapter.get(chapter.id) ?? [];
    const chAssessments = assessmentsByChapter.get(chapter.id) ?? [];
    const chMistakes = mistakesByChapter.get(chapter.id) ?? [];
    const chRevs = revisionsByChapter.get(chapter.id) ?? [];
    const prereqEval = params.prerequisiteMap?.get(chapter.id);

    const difficultyBreakdown: Record<
      QuestionDifficulty,
      { attempted: number; correct: number }
    > = {
      Easy: { attempted: 0, correct: 0 },
      Medium: { attempted: 0, correct: 0 },
      Hard: { attempted: 0, correct: 0 },
      "Board Level": { attempted: 0, correct: 0 },
    };

    let weightedEarned = 0;
    let weightedMax = 0;
    let totalRawCorrect = 0;
    let totalQuestionsAttempted = 0;
    let lastPracticeDate: string | null = null;

    const topicMissCounts = new Map<string, { total: number; missed: number }>();

    for (const att of chAttempts) {
      totalQuestionsAttempted += 1;
      const diff = att.difficulty ?? "Medium";
      const diffWeight = DIFFICULTY_WEIGHT[diff] ?? 1;
      const maxM = Math.max(1, att.maxMarks || 1);
      const earnedFrac = Math.max(0, Math.min(1, att.marksAwarded / maxM));

      difficultyBreakdown[diff].attempted += 1;
      if (att.isCorrect || earnedFrac >= 0.7) {
        difficultyBreakdown[diff].correct += 1;
        totalRawCorrect += 1;
      }

      weightedEarned += earnedFrac * diffWeight;
      weightedMax += diffWeight;

      const dIso = toLocalIsoDate(att.attemptedAt);
      if (dIso && (!lastPracticeDate || dIso > lastPracticeDate)) {
        lastPracticeDate = dIso;
      }

      const topicKey = att.topic?.trim() || "General";
      const tm = topicMissCounts.get(topicKey) ?? { total: 0, missed: 0 };
      tm.total += 1;
      if (!att.isCorrect && earnedFrac < 0.7) tm.missed += 1;
      topicMissCounts.set(topicKey, tm);
    }

    for (const log of chLogs) {
      const logTotal = Math.max(0, log.totalCount);
      const logCorrect = Math.max(0, Math.min(logTotal, log.correctCount));
      totalQuestionsAttempted += logTotal;
      totalRawCorrect += logCorrect;
      difficultyBreakdown.Medium.attempted += logTotal;
      difficultyBreakdown.Medium.correct += logCorrect;
      weightedEarned += logCorrect * 1.0;
      weightedMax += logTotal * 1.0;

      const dIso = toLocalIsoDate(log.recordedAt);
      if (dIso && (!lastPracticeDate || dIso > lastPracticeDate)) {
        lastPracticeDate = dIso;
      }
    }

    const assessmentCount = chAssessments.length;
    const assessmentAveragePercent =
      assessmentCount > 0
        ? Math.round(
            chAssessments.reduce((sum, a) => sum + a.scorePercent, 0) /
              assessmentCount
          )
        : null;

    if (assessmentCount > 0) {
      for (const a of chAssessments) {
        const dIso = toLocalIsoDate(a.completedAt);
        if (dIso && (!lastPracticeDate || dIso > lastPracticeDate)) {
          lastPracticeDate = dIso;
        }
        for (const wt of a.weakTopics) {
          const tm = topicMissCounts.get(wt) ?? { total: 1, missed: 1 };
          if (tm.missed === 0) tm.missed += 1;
          topicMissCounts.set(wt, tm);
        }
      }
    }

    let lastRevisionDate: string | null = null;
    let overdueRevisionDays = 0;
    let revisionDueToday = false;
    let understoodYes = 0;
    let understoodTotal = 0;

    for (const rev of chRevs) {
      if (
        rev.lastCompletedDate &&
        (!lastRevisionDate || rev.lastCompletedDate > lastRevisionDate)
      ) {
        lastRevisionDate = rev.lastCompletedDate;
      }
      if (rev.status === "scheduled") {
        const delta = diffCalendarDays(rev.nextDueDate, todayIso);
        if (delta > 0) {
          overdueRevisionDays = Math.max(overdueRevisionDays, delta);
        } else if (delta === 0) {
          revisionDueToday = true;
        }
      }
      for (const h of rev.history) {
        if (typeof h.understood === "boolean") {
          understoodTotal += 1;
          if (h.understood) understoodYes += 1;
        }
      }
    }

    const revisionUnderstandScore =
      understoodTotal > 0
        ? Math.round((understoodYes / understoodTotal) * 100)
        : null;

    const daysSinceLastPractice = lastPracticeDate
      ? Math.max(0, diffCalendarDays(lastPracticeDate, todayIso))
      : null;
    const daysSinceLastRevision = lastRevisionDate
      ? Math.max(0, diffCalendarDays(lastRevisionDate, todayIso))
      : null;

    const mistakeCount = chMistakes.length;
    const uncorrectedMistakeCount = chMistakes.filter((m) => !m.corrected).length;
    for (const m of chMistakes) {
      if (!m.corrected) {
        const topicKey = m.topic?.trim() || "General";
        const tm = topicMissCounts.get(topicKey) ?? { total: 1, missed: 0 };
        tm.missed += 1;
        topicMissCounts.set(topicKey, tm);
      }
    }

    const weakTopics = Array.from(topicMissCounts.entries())
      .filter(([, v]) => v.missed > 0)
      .sort((a, b) => b[1].missed - a[1].missed)
      .slice(0, 4)
      .map(([topic]) => topic);

    const rawAccuracyPercent =
      totalQuestionsAttempted > 0
        ? Math.round((totalRawCorrect / totalQuestionsAttempted) * 100)
        : assessmentAveragePercent;

    // Sample-size confidence & Bayesian damping
    let confidence: MasteryConfidence = "insufficient_data";
    let confidenceReason =
      "Not enough data yet — attempt questions or diagnostics to build evidence.";
    let hasSufficientEvidence = false;
    let masteryScore: number | null = null;

    const effectiveSample = totalQuestionsAttempted + assessmentCount * 3;
    if (effectiveSample > 0 && weightedMax + assessmentCount * 3 > 0) {
      const basePct =
        weightedMax > 0 ? (weightedEarned / weightedMax) * 100 : assessmentAveragePercent ?? 0;
      const blendedBase =
        assessmentAveragePercent !== null && weightedMax > 0
          ? basePct * 0.72 + assessmentAveragePercent * 0.28
          : basePct;

      // Bayesian shrinkage toward prior 50 to prevent 1/1 = 100% inflation
      const dampedScore =
        (blendedBase * effectiveSample + 50 * 4) / (effectiveSample + 4);

      const higherDiffAttempts =
        difficultyBreakdown.Medium.attempted +
        difficultyBreakdown.Hard.attempted +
        difficultyBreakdown["Board Level"].attempted;
      const hardOrBoardAttempts =
        difficultyBreakdown.Hard.attempted +
        difficultyBreakdown["Board Level"].attempted;

      let difficultyCap = 100;
      if (effectiveSample < 4) {
        confidence = "low";
        hasSufficientEvidence = false;
        difficultyCap = 65;
        confidenceReason = `Small sample (${totalQuestionsAttempted} question${totalQuestionsAttempted === 1 ? "" : "s"}). Attempt >= 4 questions for reliable mastery.`;
      } else if (effectiveSample < 10) {
        confidence = "moderate";
        hasSufficientEvidence = true;
        difficultyCap = hardOrBoardAttempts > 0 ? 92 : 84;
        confidenceReason = `Moderate sample (${totalQuestionsAttempted} questions). Add Hard/Board Level practice to validate top mastery.`;
      } else {
        confidence = "high";
        hasSufficientEvidence = true;
        difficultyCap =
          hardOrBoardAttempts >= 2 ? 100 : higherDiffAttempts >= 4 ? 90 : 76;
        confidenceReason = `Strong evidence base (${totalQuestionsAttempted} questions across ${assessmentCount} assessment${assessmentCount === 1 ? "" : "s"}).`;
      }

      // Penalties for uncorrected mistakes, unrevised staleness, low revision understanding
      const mistakePenalty = Math.min(15, uncorrectedMistakeCount * 3);
      const stalePenalty =
        overdueRevisionDays > 0
          ? Math.min(12, overdueRevisionDays * 2)
          : daysSinceLastPractice !== null && daysSinceLastPractice >= 21
            ? 8
            : 0;
      const revisionBoost =
        revisionUnderstandScore !== null && revisionUnderstandScore >= 80 ? 3 : 0;

      masteryScore = Math.max(
        0,
        Math.min(
          difficultyCap,
          Math.round(dampedScore - mistakePenalty - stalePenalty + revisionBoost)
        )
      );
    }

    // Determine AdaptiveChapterState (Part 3: Locked, Available, Learning, Practising, Revision Due, Mastered)
    let adaptiveState: AdaptiveChapterState;
    if (prereqEval?.isLocked) {
      adaptiveState = "Locked";
    } else if (overdueRevisionDays > 0 || revisionDueToday) {
      adaptiveState = "Revision Due";
    } else if (
      chapter.status === "Mastered" &&
      (masteryScore === null ? false : masteryScore >= 75 && hasSufficientEvidence)
    ) {
      adaptiveState = "Mastered";
    } else if (chapter.status === "Practised" || totalQuestionsAttempted > 0) {
      adaptiveState = "Practising";
    } else if (chapter.status === "Learning" || focusMinutes > 0 || chapter.progressPercent > 0) {
      adaptiveState = "Learning";
    } else {
      adaptiveState = "Available";
    }

    // Performance bucket & priority score
    const reasons: string[] = [];
    let bucket: ChapterPerformanceBucket;
    let priorityScore = 0;

    const hasAnyActivity =
      !chapter.isPlaceholder ||
      chapter.progressPercent > 0 ||
      chapter.status !== "Not Started" ||
      focusMinutes > 0 ||
      totalQuestionsAttempted > 0 ||
      chRevs.length > 0 ||
      assessmentCount > 0;

    if (!hasAnyActivity && masteryScore === null) {
      bucket = "insufficient_data";
      reasons.push("Not enough data yet");
      priorityScore = 5;
    } else if (overdueRevisionDays > 0 || revisionDueToday) {
      bucket = "needs_revision";
      reasons.push(
        overdueRevisionDays > 0
          ? `Revision overdue by ${overdueRevisionDays}d`
          : "Spaced revision due today"
      );
      priorityScore = 82 + Math.min(35, overdueRevisionDays * 5);
    } else if (daysSinceLastRevision !== null && daysSinceLastRevision >= 14) {
      bucket = "needs_revision";
      reasons.push(`${daysSinceLastRevision} days since last revision`);
      priorityScore = 66 + Math.min(25, daysSinceLastRevision);
    } else if (masteryScore !== null && masteryScore < 65) {
      bucket = "needs_practice";
      reasons.push(`Evidence mastery ${masteryScore}% (${totalQuestionsAttempted} Qs)`);
      if (uncorrectedMistakeCount > 0) {
        reasons.push(`${uncorrectedMistakeCount} uncorrected mistake(s)`);
      }
      priorityScore = 76 + (70 - masteryScore);
    } else if (uncorrectedMistakeCount >= 2) {
      bucket = "needs_practice";
      reasons.push(`${uncorrectedMistakeCount} open errors in Mistake Notebook`);
      priorityScore = 68 + uncorrectedMistakeCount * 3;
    } else if (
      chapter.status === "Mastered" &&
      (masteryScore === null || !hasSufficientEvidence)
    ) {
      bucket = "needs_practice";
      reasons.push("Marked Mastered in syllabus, but needs question evidence to verify");
      priorityScore = 58;
    } else if (chapter.status !== "Mastered" && chapter.progressPercent < 75) {
      bucket = "needs_practice";
      reasons.push(`${chapter.status} · ${chapter.progressPercent}% syllabus progress`);
      priorityScore = 48 + Math.round((100 - chapter.progressPercent) / 2);
    } else if (masteryScore !== null && masteryScore >= 75 && hasSufficientEvidence) {
      bucket = "strong";
      reasons.push(`Evidence mastery ${masteryScore}% (${totalQuestionsAttempted} Qs)`);
      priorityScore = 10;
    } else {
      bucket = "strong";
      reasons.push(`${chapter.status} · ${chapter.progressPercent}% syllabus progress`);
      priorityScore = 18;
    }

    const importanceLabel = chapter.weightageVerified
      ? `Verified CBSE Weightage: ${chapter.marksWeight} marks`
      : chapter.marksWeight > 0
        ? `Internal Estimate: ${chapter.marksWeight} pts (Unverified CBSE weightage)`
        : `Internal Priority: ${chapter.internalImportance ?? "Standard"} (Unverified CBSE weightage)`;

    result.set(chapter.id, {
      chapter,
      adaptiveState,
      bucket,
      masteryScore,
      rawAccuracyPercent,
      confidence,
      confidenceReason,
      hasSufficientEvidence,
      totalQuestionsAttempted,
      difficultyBreakdown,
      assessmentAveragePercent,
      assessmentCount,
      focusMinutes,
      mistakeCount,
      uncorrectedMistakeCount,
      weakTopics,
      lastPracticeDate,
      daysSinceLastPractice,
      lastRevisionDate,
      daysSinceLastRevision,
      overdueRevisionDays,
      revisionDueToday,
      revisionUnderstandScore,
      reasons,
      priorityScore,
      importanceLabel,
    });
  }

  return result;
}
