import type {
  ExamEventRecord,
  QuestionCategory,
  QuestionDifficulty,
  SubjectId,
} from "../types";
import { getTodayIso } from "../utils/gamification";
import { diffCalendarDays } from "../utils/streakEngine";
import type { ChapterMasteryEvidence } from "./masteryEngine";
import type { ChapterPrerequisiteEvaluation } from "./prerequisiteEngine";

export interface ChapterSmartRecommendation {
  chapterId: string;
  subjectId: SubjectId;
  chapterTitle: string;
  recommendedQuestionCount: number;
  recommendedDifficulty: QuestionDifficulty;
  recommendedQuestionType: QuestionCategory;
  topicsRequiringAttention: string[];
  needsConceptualLearning: boolean;
  revisionDue: boolean;
  readyForHarderLevel: boolean;
  nextActionLabel: string;
  urgencyScore: number;
  reasons: string[];
  weightageNotice: string;
}

const SUBJECT_PREFERRED_CATEGORY: Record<SubjectId, QuestionCategory> = {
  physics: "Numerical Problem",
  chemistry: "Assertion and Reason",
  mathematics: "Long Answer",
  computer_science: "Programming",
  english: "Short Answer",
  physical_education: "Case-Based",
};

export function generateChapterRecommendations(params: {
  masteryMap: Map<string, ChapterMasteryEvidence>;
  prerequisiteMap: Map<string, ChapterPrerequisiteEvaluation>;
  exams: ExamEventRecord[];
  dailyAvailableMinutes: number;
  todayIso?: string;
}): ChapterSmartRecommendation[] {
  const todayIso = params.todayIso ?? getTodayIso();

  // Compute nearest exam urgency per subject/chapter
  const upcomingExams = params.exams.filter(
    (e) => diffCalendarDays(todayIso, e.examDate) >= 0
  );

  const recs: ChapterSmartRecommendation[] = [];

  for (const ev of params.masteryMap.values()) {
    const ch = ev.chapter;
    const prereq = params.prerequisiteMap.get(ch.id);
    const reasons: string[] = [];

    // Check exam proximity
    let nearestExamDays: number | null = null;
    let nearestExamTitle: string | null = null;
    for (const ex of upcomingExams) {
      const matchesSubject = ex.subjectId === "all" || ex.subjectId === ch.subjectId;
      const matchesChapter =
        ex.targetChapterIds.length === 0 || ex.targetChapterIds.includes(ch.id);
      if (matchesSubject && matchesChapter) {
        const days = diffCalendarDays(todayIso, ex.examDate);
        if (nearestExamDays === null || days < nearestExamDays) {
          nearestExamDays = days;
          nearestExamTitle = ex.title;
        }
      }
    }

    const needsConceptualLearning =
      ev.adaptiveState === "Available" ||
      ev.adaptiveState === "Learning" ||
      ch.progressPercent < 35;

    const revisionDue =
      ev.overdueRevisionDays > 0 ||
      ev.revisionDueToday ||
      (ev.daysSinceLastRevision !== null && ev.daysSinceLastRevision >= 14);

    const readyForHarderLevel =
      ev.hasSufficientEvidence &&
      (ev.masteryScore ?? 0) >= 75 &&
      ev.difficultyBreakdown.Hard.attempted +
        ev.difficultyBreakdown["Board Level"].attempted <
        3;

    // Recommend question difficulty & count based on mastery + available study time
    const timeFactor = params.dailyAvailableMinutes >= 120 ? 1 : 0.7;
    let recommendedDifficulty: QuestionDifficulty = "Medium";
    let recommendedQuestionCount = Math.round(6 * timeFactor);
    let recommendedQuestionType: QuestionCategory =
      SUBJECT_PREFERRED_CATEGORY[ch.subjectId] ?? "MCQ";

    if (prereq?.isLocked) {
      recommendedDifficulty = "Easy";
      recommendedQuestionCount = 4;
      recommendedQuestionType = "MCQ";
      const missingNames = prereq.missingRequirements
        .map((m) => m.prerequisiteChapter?.title ?? m.dependency.requiredConcept)
        .join(", ");
      reasons.push(`Locked until prerequisite met (${missingNames}).`);
    } else if (ev.masteryScore === null) {
      recommendedDifficulty = needsConceptualLearning ? "Easy" : "Medium";
      recommendedQuestionCount = 5;
      recommendedQuestionType = "MCQ";
      reasons.push(
        "No question practice evidence yet — run a baseline check before advancing."
      );
    } else if (ev.masteryScore < 55) {
      recommendedDifficulty = "Easy";
      recommendedQuestionCount = Math.round(8 * timeFactor);
      recommendedQuestionType = "MCQ";
      reasons.push(
        `Mastery is ${ev.masteryScore}% — rebuild accuracy with Easy concept checks first.`
      );
    } else if (ev.masteryScore < 75) {
      recommendedDifficulty = "Medium";
      recommendedQuestionCount = Math.round(8 * timeFactor);
      reasons.push(
        `Mastery is ${ev.masteryScore}% (${ev.confidence} confidence) — target Medium application drills.`
      );
    } else if (readyForHarderLevel) {
      recommendedDifficulty = "Board Level";
      recommendedQuestionCount = Math.round(6 * timeFactor);
      reasons.push(
        "Strong accuracy on standard items — ready for Hard / Board Level questions."
      );
    } else {
      recommendedDifficulty = "Hard";
      recommendedQuestionCount = 4;
      reasons.push("Maintain retention with periodic Hard/Board-style mixed checks.");
    }

    if (ev.uncorrectedMistakeCount > 0) {
      reasons.push(
        `${ev.uncorrectedMistakeCount} uncorrected mistake${ev.uncorrectedMistakeCount === 1 ? "" : "s"} recorded in Mistake Notebook.`
      );
    }
    if (revisionDue) {
      reasons.push(
        ev.overdueRevisionDays > 0
          ? `Spaced revision overdue by ${ev.overdueRevisionDays} days.`
          : "Spaced revision due to protect retention."
      );
    }
    if (nearestExamDays !== null && nearestExamDays <= 14) {
      reasons.push(
        `Upcoming exam "${nearestExamTitle}" in ${nearestExamDays} day${nearestExamDays === 1 ? "" : "s"}.`
      );
    }

    let urgencyScore = ev.priorityScore;
    if (prereq?.isLocked) urgencyScore -= 25;
    if (nearestExamDays !== null && nearestExamDays <= 14) {
      urgencyScore += Math.max(5, 25 - nearestExamDays);
    }
    if (!ch.isPlaceholder) urgencyScore += 8;

    const nextActionLabel = prereq?.isLocked
      ? "Take Prerequisite Diagnostic"
      : revisionDue
        ? "Complete Revision Block"
        : needsConceptualLearning
          ? "Study Concepts & Log Focus"
          : ev.uncorrectedMistakeCount > 0
            ? "Fix Mistakes & Re-Practise"
            : readyForHarderLevel
              ? "Challenge Board-Level Set"
              : "Practise in Question Forge";

    recs.push({
      chapterId: ch.id,
      subjectId: ch.subjectId,
      chapterTitle: ch.title,
      recommendedQuestionCount: Math.max(3, recommendedQuestionCount),
      recommendedDifficulty,
      recommendedQuestionType,
      topicsRequiringAttention:
        ev.weakTopics.length > 0 ? ev.weakTopics : ch.keyTopics.slice(0, 2),
      needsConceptualLearning,
      revisionDue,
      readyForHarderLevel,
      nextActionLabel,
      urgencyScore,
      reasons,
      weightageNotice: ev.importanceLabel,
    });
  }

  return recs.sort((a, b) => b.urgencyScore - a.urgencyScore);
}
