import type {
  AcademicProgressionPolicyRecord,
  AssessmentResultRecord,
  ChapterDependencyRecord,
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  ProgressRecord,
  QuestionAttemptRecord,
  QuestionRecord,
  RevisionItemRecord,
  StudentProfileRecord,
  StudySessionLog,
  StudyTaskRecord,
  SubjectRecord,
  UserPreferences,
} from "../types";
import { getTodayIso } from "../utils/gamification";
import {
  type AcademicProgressionReport,
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
  evaluateAcademicProgression,
} from "./academicProgression";
import {
  type ChapterMasteryEvidence,
  computeChaptersMastery,
} from "./masteryEngine";
import {
  type ChapterPrerequisiteEvaluation,
  evaluateChapterPrerequisites,
} from "./prerequisiteEngine";
import {
  type ChapterSmartRecommendation,
  generateChapterRecommendations,
} from "./academicRecommendations";

export interface SubjectIntelligenceSummary {
  subject: SubjectRecord;
  totalChapters: number;
  syllabusCompletionPercent: number;
  masteredChapters: number;
  inProgressChapters: number;
  lockedChapters: number;
  weakChaptersCount: number;
  demonstratedMasteryPercent: number | null;
  totalQuestionsAttempted: number;
  overallAccuracyPercent: number | null;
  focusMinutes: number;
}

export interface CentralAcademicSnapshot {
  todayIso: string;
  profile: StudentProfileRecord;
  policy: AcademicProgressionPolicyRecord;
  masteryMap: Map<string, ChapterMasteryEvidence>;
  chapterList: ChapterMasteryEvidence[];
  prerequisiteMap: Map<string, ChapterPrerequisiteEvaluation>;
  recommendations: ChapterSmartRecommendation[];
  recommendationMap: Map<string, ChapterSmartRecommendation>;
  progression: AcademicProgressionReport;
  subjectSummaries: SubjectIntelligenceSummary[];
  recommendedNextChapter: ChapterSmartRecommendation | null;
  weakChapterAlerts: ChapterMasteryEvidence[];
  unlockNotifications: Array<{
    chapter: ChapterRecord;
    unlock: PrerequisiteUnlockRecord;
  }>;
  practiceSummary: {
    totalQuestionsAttempted: number;
    overallAccuracyPercent: number | null;
    uncorrectedMistakes: number;
    totalMistakes: number;
    totalAssessmentsCompleted: number;
    strongestSubject: SubjectIntelligenceSummary | null;
    weakestSubject: SubjectIntelligenceSummary | null;
  };
}

export interface AcademicEngineInput {
  profile: StudentProfileRecord | null | undefined;
  policy: AcademicProgressionPolicyRecord | null | undefined;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  dependencies: ChapterDependencyRecord[];
  unlocks: PrerequisiteUnlockRecord[];
  questions: QuestionRecord[];
  questionAttempts: QuestionAttemptRecord[];
  assessmentResults: AssessmentResultRecord[];
  mistakes: MistakeRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  tasks: StudyTaskRecord[];
  exams: ExamEventRecord[];
  progress: ProgressRecord;
  preferences: UserPreferences;
  todayIso?: string;
}

/**
 * Single Central Academic Intelligence Engine.
 * Feeds Dashboard, Syllabus, Student Profile, Academic Level View, Question Forge,
 * Adaptive Planner, and Daily Revision Block from one unified calculation pass.
 */
export function buildCentralAcademicSnapshot(
  input: AcademicEngineInput
): CentralAcademicSnapshot {
  const todayIso = input.todayIso ?? getTodayIso();
  const profile =
    input.profile ??
    createDefaultStudentProfile(input.preferences.dailyGoalMinutes || 120);
  const policy = input.policy ?? createDefaultProgressionPolicy();

  // Only non-archived chapters participate in active syllabus completion & future planning
  const activeChapters = input.chapters.filter((c) => !c.archived);

  const prerequisiteMap = evaluateChapterPrerequisites({
    chapters: activeChapters,
    dependencies: input.dependencies,
    unlocks: input.unlocks,
  });

  const masteryMap = computeChaptersMastery({
    chapters: activeChapters,
    sessions: input.sessions,
    revisions: input.revisions,
    practiceLogs: input.practiceLogs,
    questionAttempts: input.questionAttempts,
    assessmentResults: input.assessmentResults,
    mistakes: input.mistakes,
    prerequisiteMap,
    todayIso,
  });

  const chapterList = Array.from(masteryMap.values());

  const recommendations = generateChapterRecommendations({
    masteryMap,
    prerequisiteMap,
    exams: input.exams,
    dailyAvailableMinutes:
      profile.dailyAvailableMinutes || input.preferences.dailyGoalMinutes || 120,
    todayIso,
  });
  const recommendationMap = new Map(recommendations.map((r) => [r.chapterId, r]));

  const progression = evaluateAcademicProgression({
    policy,
    subjects: input.subjects,
    chapters: activeChapters,
    chapterEvidence: chapterList.map((ev) => ({
      chapterId: ev.chapter.id,
      subjectId: ev.chapter.subjectId,
      masteryScore: ev.masteryScore,
      hasSufficientEvidence: ev.hasSufficientEvidence,
      attemptCount: ev.totalQuestionsAttempted,
    })),
    unlocks: input.unlocks,
    assessmentResults: input.assessmentResults,
  });

  const subjectSummaries: SubjectIntelligenceSummary[] = input.subjects.map(
    (subject) => {
      const chEvs = chapterList.filter((e) => e.chapter.subjectId === subject.id);
      const totalChapters = chEvs.length;
      const syllabusCompletionPercent =
        totalChapters > 0
          ? Math.round(
              chEvs.reduce(
                (s, e) => s + Math.max(0, Math.min(100, e.chapter.progressPercent)),
                0
              ) / totalChapters
            )
          : 0;
      const masteredChapters = chEvs.filter(
        (e) => e.chapter.status === "Mastered" || e.chapter.progressPercent >= 100
      ).length;
      const inProgressChapters = chEvs.filter(
        (e) =>
          e.chapter.status !== "Mastered" &&
          (e.chapter.progressPercent > 0 || e.chapter.status !== "Not Started")
      ).length;
      const lockedChapters = chEvs.filter(
        (e) => e.adaptiveState === "Locked"
      ).length;
      const weakChaptersCount = chEvs.filter(
        (e) =>
          e.bucket === "needs_practice" ||
          e.bucket === "needs_revision" ||
          (e.masteryScore !== null && e.masteryScore < 65)
      ).length;

      const evidenced = chEvs.filter(
        (e) => e.hasSufficientEvidence && e.masteryScore !== null
      );
      const demonstratedMasteryPercent =
        evidenced.length > 0
          ? Math.round(
              evidenced.reduce((s, e) => s + (e.masteryScore ?? 0), 0) /
                evidenced.length
            )
          : null;

      const totalQuestionsAttempted = chEvs.reduce(
        (s, e) => s + e.totalQuestionsAttempted,
        0
      );
      const focusMinutes = chEvs.reduce((s, e) => s + e.focusMinutes, 0);

      // Weighted overall accuracy from attempts + logs
      const subjAttempts = input.questionAttempts.filter(
        (a) => a.subjectId === subject.id
      );
      const subjLogs = input.practiceLogs.filter(
        (p) => p.subjectId === subject.id
      );
      let corr = subjAttempts.filter((a) => a.isCorrect).length;
      let tot = subjAttempts.length;
      for (const l of subjLogs) {
        corr += Math.max(0, l.correctCount);
        tot += Math.max(0, l.totalCount);
      }
      const overallAccuracyPercent =
        tot > 0 ? Math.round((corr / tot) * 100) : null;

      return {
        subject,
        totalChapters,
        syllabusCompletionPercent,
        masteredChapters,
        inProgressChapters,
        lockedChapters,
        weakChaptersCount,
        demonstratedMasteryPercent,
        totalQuestionsAttempted,
        overallAccuracyPercent,
        focusMinutes,
      };
    }
  );

  // Aggregate practice metrics across all stored attempts + practice logs
  let globalCorrect = input.questionAttempts.filter((a) => a.isCorrect).length;
  let globalTotal = input.questionAttempts.length;
  for (const log of input.practiceLogs) {
    globalCorrect += Math.max(0, log.correctCount);
    globalTotal += Math.max(0, log.totalCount);
  }
  const overallAccuracyPercent =
    globalTotal > 0 ? Math.round((globalCorrect / globalTotal) * 100) : null;

  const subjectsWithAccuracy = subjectSummaries.filter(
    (s) => s.overallAccuracyPercent !== null && s.totalQuestionsAttempted >= 3
  );
  const strongestSubject =
    subjectsWithAccuracy.length > 0
      ? [...subjectsWithAccuracy].sort(
          (a, b) => (b.overallAccuracyPercent ?? 0) - (a.overallAccuracyPercent ?? 0)
        )[0]
      : null;
  const weakestSubject =
    subjectsWithAccuracy.length > 1
      ? [...subjectsWithAccuracy].sort(
          (a, b) => (a.overallAccuracyPercent ?? 0) - (b.overallAccuracyPercent ?? 0)
        )[0]
      : null;

  const weakChapterAlerts = chapterList
    .filter(
      (e) =>
        e.bucket === "needs_revision" ||
        (e.bucket === "needs_practice" &&
          (e.uncorrectedMistakeCount > 0 ||
            (e.masteryScore !== null && e.masteryScore < 65)))
    )
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 6);

  const recommendedNextChapter =
    recommendations.find(
      (r) => !(prerequisiteMap.get(r.chapterId)?.isLocked ?? false)
    ) ??
    recommendations[0] ??
    null;

  const chaptersById = new Map(input.chapters.map((c) => [c.id, c]));
  const unlockNotifications = [...input.unlocks]
    .sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt))
    .slice(0, 5)
    .map((unlock) => ({
      chapter: chaptersById.get(unlock.chapterId),
      unlock,
    }))
    .filter((item): item is { chapter: ChapterRecord; unlock: PrerequisiteUnlockRecord } =>
      Boolean(item.chapter)
    );

  return {
    todayIso,
    profile,
    policy,
    masteryMap,
    chapterList,
    prerequisiteMap,
    recommendations,
    recommendationMap,
    progression,
    subjectSummaries,
    recommendedNextChapter,
    weakChapterAlerts,
    unlockNotifications,
    practiceSummary: {
      totalQuestionsAttempted: globalTotal,
      overallAccuracyPercent,
      uncorrectedMistakes: input.mistakes.filter((m) => !m.corrected).length,
      totalMistakes: input.mistakes.length,
      totalAssessmentsCompleted: input.assessmentResults.length,
      strongestSubject,
      weakestSubject,
    },
  };
}
