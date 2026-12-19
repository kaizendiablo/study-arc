import { describe, expect, it } from "vitest";
import { computeChaptersMastery } from "../src/academic/masteryEngine";
import { evaluateChapterPrerequisites } from "../src/academic/prerequisiteEngine";
import {
  createDefaultProgressionPolicy,
  evaluateAcademicProgression,
} from "../src/academic/academicProgression";
import { SUBJECTS, buildPlaceholderChapters } from "../src/data/curriculum";
import type {
  ChapterDependencyRecord,
  PrerequisiteUnlockRecord,
  QuestionAttemptRecord,
} from "../src/types";

function makeAttempt(params: {
  id: string;
  chapterId: string;
  subjectId: "physics" | "chemistry";
  isCorrect: boolean;
  attemptedAt: string;
}): QuestionAttemptRecord {
  return {
    id: params.id,
    questionId: `q-${params.id}`,
    subjectId: params.subjectId,
    chapterId: params.chapterId,
    topic: "Core Topic",
    category: "MCQ",
    difficulty: "Medium",
    studentAnswer: params.isCorrect ? "A" : "B",
    selectedOptionIndex: params.isCorrect ? 0 : 1,
    isCorrect: params.isCorrect,
    marksAwarded: params.isCorrect ? 1 : 0,
    maxMarks: 1,
    evaluation: {
      isCorrect: params.isCorrect,
      marksAwarded: params.isCorrect ? 1 : 0,
      maxMarks: 1,
      expectedPoints: [],
      missingConcepts: [],
      calculationErrors: [],
      incorrectReasoning: [],
      suggestedCorrection: "",
      modelAnswer: "A",
      evaluationMode: "deterministic",
      confidenceLabel: "Exact",
    },
    timeSpentSeconds: 30,
    attemptedAt: params.attemptedAt,
  };
}

describe("Academic Mastery, Prerequisites & Progression (Phase 4)", () => {
  it("distinguishes insufficient data from weak vs strong chapter mastery", () => {
    const chapters = buildPlaceholderChapters();
    const chWeak = chapters[0];
    const chStrong = chapters[1];
    const chEmpty = chapters[2];

    const attempts: QuestionAttemptRecord[] = [
      // 4 incorrect out of 5 on chWeak
      ...Array.from({ length: 5 }, (_, i) =>
        makeAttempt({
          id: `w-${i}`,
          chapterId: chWeak.id,
          subjectId: "physics",
          isCorrect: i === 0,
          attemptedAt: `2026-12-1${i}T10:00:00.000Z`,
        })
      ),
      // 6 correct out of 6 on chStrong
      ...Array.from({ length: 6 }, (_, i) =>
        makeAttempt({
          id: `s-${i}`,
          chapterId: chStrong.id,
          subjectId: "physics",
          isCorrect: true,
          attemptedAt: `2026-12-1${i}T11:00:00.000Z`,
        })
      ),
    ];

    const masteryMap = computeChaptersMastery({
      chapters,
      questionAttempts: attempts,
      assessmentResults: [],
      mistakes: [],
      sessions: [],
      revisions: [],
      practiceLogs: [],
      todayIso: "2026-12-18",
    });

    const weakEv = masteryMap.get(chWeak.id)!;
    const strongEv = masteryMap.get(chStrong.id)!;
    const emptyEv = masteryMap.get(chEmpty.id)!;

    expect(emptyEv.confidence).toBe("insufficient_data");
    expect(weakEv.hasSufficientEvidence).toBe(true);
    expect(strongEv.hasSufficientEvidence).toBe(true);
    expect(strongEv.masteryScore!).toBeGreaterThan(weakEv.masteryScore!);
  });

  it("locks chapters with missing prerequisites and unlocks after verified diagnostic pass", () => {
    const chapters = buildPlaceholderChapters().map((ch, idx) =>
      idx < 2 ? { ...ch, isPlaceholder: false, status: "Not Started" as const, progressPercent: 0 } : ch
    );
    const prereqCh = chapters[0];
    const targetCh = chapters[1];

    const deps: ChapterDependencyRecord[] = [
      {
        id: "dep-1",
        chapterId: targetCh.id,
        prerequisiteChapterId: prereqCh.id,
        requiredConcept: "Vector Fundamentals",
        strength: "required",
        minDiagnosticPercent: 60,
        reason: "Required for field superposition",
        verified: true,
        source: "default_cbse",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ];

    const lockedMap = evaluateChapterPrerequisites({
      chapters,
      dependencies: deps,
      unlocks: [],
    });
    expect(lockedMap.get(targetCh.id)?.isLocked).toBe(true);
    expect(lockedMap.get(targetCh.id)?.missingRequirements).toHaveLength(1);

    const unlocks: PrerequisiteUnlockRecord[] = [
      {
        id: "unl-1",
        chapterId: targetCh.id,
        prerequisiteChapterId: prereqCh.id,
        method: "diagnostic",
        scorePercent: 80,
        note: "Passed diagnostic",
        unlockedAt: "2026-12-18T10:00:00.000Z",
      },
    ];
    const unlockedMap = evaluateChapterPrerequisites({
      chapters,
      dependencies: deps,
      unlocks,
    });
    expect(unlockedMap.get(targetCh.id)?.isLocked).toBe(false);
  });

  it("never advances academic level on syllabus checkboxes alone without demonstrated mastery", () => {
    const chapters = buildPlaceholderChapters().map((ch) => ({
      ...ch,
      progressPercent: 100,
      status: "Mastered" as const,
    }));
    const policy = createDefaultProgressionPolicy();

    const report = evaluateAcademicProgression({
      policy,
      subjects: SUBJECTS,
      chapters,
      chapterEvidence: chapters.map((ch) => ({
        chapterId: ch.id,
        subjectId: ch.subjectId,
        masteryScore: null,
        hasSufficientEvidence: false,
        attemptCount: 0,
      })),
      unlocks: [],
      assessmentResults: [],
    });

    expect(report.syllabusCompletionPercent).toBe(100);
    expect(report.currentLevel).toBe(1);
    expect(report.blockedReason).toBeTruthy();
  });
});
