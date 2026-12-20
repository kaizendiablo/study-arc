import { getSubjectById } from "../data/curriculum";
import type {
  AcademicLevelNumber,
  AcademicLevelTitle,
  AcademicProgressionHistoryRecord,
  AcademicProgressionPolicyRecord,
  AssessmentRecord,
  AssessmentResultRecord,
  ChapterDependencyRecord,
  DependencyStrength,
  ExamEventRecord,
  MistakeRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  QuestionAttemptRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  QuestionVerificationStatus,
  RevisionItemRecord,
  StudentProfileRecord,
  SubjectId,
} from "../types";
import { REWARD_RULES } from "../utils/xpEngine";
import {
  advanceRevisionOnCompletion,
  buildNewRevisionItem,
} from "../utils/revisionEngine";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../academic/academicProgression";
import {
  suggestVerifiedDependenciesForChapters,
  wouldCreateDependencyCycle,
} from "../academic/curriculumGraph";
import { isValidIsoCalendarDate, nextUniqueTxId } from "./helpers";
import { db, type StudyArcDatabase } from "./schema";
import { grantUniqueXpInTx } from "./xp";

export async function scheduleChapterRevision(
  params: {
    chapterId: string;
    startDateIso?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<RevisionItemRecord | undefined> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.revisionItems],
    async () => {
      const chapter = await targetDb.chapters.get(params.chapterId);
      if (!chapter) return undefined;

      const existingActive = await targetDb.revisionItems
        .where("chapterId")
        .equals(chapter.id)
        .filter((r) => r.status === "scheduled")
        .first();
      if (existingActive) return existingActive;

      const item = buildNewRevisionItem({
        chapter,
        startDateIso: params.startDateIso,
      });
      await targetDb.revisionItems.put(item);
      return item;
    }
  );
}

export async function completeRevisionItem(
  params: {
    revisionId: string;
    completedDateIso?: string;
    notes?: string;
    understood?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<{ item?: RevisionItemRecord; xpAwarded: number }> {
  let updated: RevisionItemRecord | undefined;
  let xpAwarded = 0;

  await targetDb.transaction(
    "rw",
    [targetDb.revisionItems, targetDb.xpTransactions, targetDb.progress],
    async () => {
      const current = await targetDb.revisionItems.get(params.revisionId);
      if (!current || current.status === "completed_cycle") return;

      const completedCycleNumber = current.cycleIndex + 1;
      const baseUpdated = advanceRevisionOnCompletion({
        item: current,
        completedDateIso: params.completedDateIso,
        notes: params.notes,
      });
      if (params.understood !== undefined && baseUpdated.history.length > 0) {
        baseUpdated.history[0] = {
          ...baseUpdated.history[0],
          understood: params.understood,
        };
      }
      updated = {
        ...baseUpdated,
        understood: params.understood ?? baseUpdated.understood ?? null,
      };
      await targetDb.revisionItems.put(updated);

      const subj = getSubjectById(current.subjectId);
      const res = await grantUniqueXpInTx(targetDb, {
        sourceKey: `revision:${current.id}:cycle:${completedCycleNumber}`,
        sourceType: "revision",
        amount: REWARD_RULES.revisionCompleteXp,
        label: `Revision Cycle ${completedCycleNumber} · ${subj.shortName}`,
        detail: current.chapterTitle,
      });
      xpAwarded = res.amount;
    }
  );

  return { item: updated, xpAwarded };
}

export async function rescheduleRevisionItem(
  revisionId: string,
  nextDueDate: string,
  targetDb: StudyArcDatabase = db
): Promise<RevisionItemRecord | undefined> {
  return targetDb.transaction("rw", [targetDb.revisionItems], async () => {
    const current = await targetDb.revisionItems.get(revisionId);
    if (!current) return undefined;
    const updated: RevisionItemRecord = {
      ...current,
      nextDueDate,
      status: "scheduled",
      updatedAt: new Date().toISOString(),
    };
    await targetDb.revisionItems.put(updated);
    return updated;
  });
}

export async function deleteRevisionItem(
  revisionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.revisionItems.delete(revisionId);
}

export async function logChapterPractice(
  input: {
    chapterId: string;
    correctCount: number;
    totalCount: number;
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<PracticeLogRecord | undefined> {
  const total = Math.max(1, Math.round(input.totalCount));
  const correct = Math.max(0, Math.min(total, Math.round(input.correctCount)));
  const accuracyPercent = Math.round((correct / total) * 100);

  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.practiceLogs],
    async () => {
      const chapter = await targetDb.chapters.get(input.chapterId);
      if (!chapter) return undefined;
      const record: PracticeLogRecord = {
        id: `prac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        correctCount: correct,
        totalCount: total,
        accuracyPercent,
        notes: input.notes?.trim() ?? "",
        recordedAt: new Date().toISOString(),
      };
      await targetDb.practiceLogs.put(record);
      return record;
    }
  );
}

export async function updateStudentProfile(
  patch: Partial<Omit<StudentProfileRecord, "id" | "createdAt">>,
  targetDb: StudyArcDatabase = db
): Promise<StudentProfileRecord> {
  return targetDb.transaction("rw", [targetDb.studentProfile], async () => {
    const current =
      (await targetDb.studentProfile.get("main")) ?? createDefaultStudentProfile();
    const updated: StudentProfileRecord = {
      ...current,
      ...patch,
      id: "main",
      name:
        patch.name !== undefined ? patch.name.trim() || current.name : current.name,
      dailyAvailableMinutes:
        typeof patch.dailyAvailableMinutes === "number" &&
        Number.isFinite(patch.dailyAvailableMinutes)
          ? Math.max(20, Math.min(480, Math.round(patch.dailyAvailableMinutes)))
          : current.dailyAvailableMinutes,
      updatedAt: new Date().toISOString(),
    };
    await targetDb.studentProfile.put(updated);
    return updated;
  });
}

export async function updateProgressionPolicy(
  levels: AcademicProgressionPolicyRecord["levels"],
  targetDb: StudyArcDatabase = db
): Promise<AcademicProgressionPolicyRecord> {
  return targetDb.transaction("rw", [targetDb.progressionPolicy], async () => {
    const current =
      (await targetDb.progressionPolicy.get("default")) ??
      createDefaultProgressionPolicy();
    const updated: AcademicProgressionPolicyRecord = {
      id: "default",
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      levels: [...levels].sort((a, b) => a.level - b.level),
    };
    await targetDb.progressionPolicy.put(updated);
    return updated;
  });
}

export async function recordProgressionTransitionIfChanged(
  params: {
    currentLevel: AcademicLevelNumber;
    currentTitle: AcademicLevelTitle;
    syllabusCompletionPercent: number;
    demonstratedMasteryPercent: number | null;
    trigger: AcademicProgressionHistoryRecord["trigger"];
  },
  targetDb: StudyArcDatabase = db
): Promise<AcademicProgressionHistoryRecord | null> {
  return targetDb.transaction("rw", [targetDb.academicProgressionHistory], async () => {
    const existing = await targetDb.academicProgressionHistory
      .orderBy("achievedAt")
      .reverse()
      .toArray();
    const lastLevel: AcademicLevelNumber = existing[0]?.toLevel ?? 1;
    if (params.currentLevel <= lastLevel && existing.length > 0) {
      return null;
    }
    if (params.currentLevel === 1 && existing.length === 0) {
      return null;
    }
    const record: AcademicProgressionHistoryRecord = {
      id: nextUniqueTxId("prog"),
      fromLevel: lastLevel,
      toLevel: params.currentLevel,
      toTitle: params.currentTitle,
      syllabusCompletionPercent: params.syllabusCompletionPercent,
      demonstratedMasteryPercent: params.demonstratedMasteryPercent,
      trigger: params.trigger,
      achievedAt: new Date().toISOString(),
    };
    await targetDb.academicProgressionHistory.put(record);
    return record;
  });
}

export async function createExamEvent(
  input: {
    title: string;
    subjectId: SubjectId | "all";
    examDate: string;
    targetChapterIds?: string[];
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<ExamEventRecord> {
  const title = input.title.trim();
  if (!title) throw new Error("Exam title is required.");
  if (!isValidIsoCalendarDate(input.examDate)) {
    throw new Error("Please select a valid calendar date for the exam.");
  }
  const now = new Date().toISOString();
  const exam: ExamEventRecord = {
    id: nextUniqueTxId("exam"),
    title,
    subjectId: input.subjectId,
    examDate: input.examDate.trim(),
    targetChapterIds: input.targetChapterIds ?? [],
    notes: input.notes?.trim() ?? "",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.exams.put(exam);
  return exam;
}

export async function deleteExamEvent(
  examId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.exams.delete(examId);
}

export async function addChapterDependency(
  input: {
    chapterId: string;
    prerequisiteChapterId: string;
    requiredConcept: string;
    strength: DependencyStrength;
    minDiagnosticPercent?: number;
    reason: string;
    verified: boolean;
    sourceLabel?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterDependencyRecord> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.chapterDependencies],
    async () => {
      const [chapter, prereq, existing] = await Promise.all([
        targetDb.chapters.get(input.chapterId),
        targetDb.chapters.get(input.prerequisiteChapterId),
        targetDb.chapterDependencies.toArray(),
      ]);
      if (!chapter || !prereq) {
        throw new Error("Both target chapter and prerequisite chapter must exist.");
      }
      if (wouldCreateDependencyCycle(existing, input.chapterId, input.prerequisiteChapterId)) {
        throw new Error(
          "Cannot add dependency because it would create a circular prerequisite loop."
        );
      }
      const duplicate = existing.find(
        (d) =>
          d.chapterId === input.chapterId &&
          d.prerequisiteChapterId === input.prerequisiteChapterId
      );
      const now = new Date().toISOString();
      const record: ChapterDependencyRecord = {
        id: duplicate?.id ?? nextUniqueTxId("dep"),
        chapterId: input.chapterId,
        prerequisiteChapterId: input.prerequisiteChapterId,
        requiredConcept: input.requiredConcept.trim() || prereq.title,
        strength: input.strength,
        minDiagnosticPercent: Math.max(
          40,
          Math.min(90, Math.round(input.minDiagnosticPercent ?? 60))
        ),
        reason:
          input.reason.trim() ||
          `Foundational concepts from ${prereq.title} support ${chapter.title}.`,
        verified: Boolean(input.verified),
        sourceLabel:
          input.sourceLabel?.trim() ||
          (input.verified ? "User-verified curriculum rule" : "Draft unverified rule"),
        createdAt: duplicate?.createdAt ?? now,
        updatedAt: now,
      };
      await targetDb.chapterDependencies.put(record);
      return record;
    }
  );
}

export async function deleteChapterDependency(
  dependencyId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.chapterDependencies.delete(dependencyId);
}

export async function syncSuggestedDependencies(
  targetDb: StudyArcDatabase = db
): Promise<ChapterDependencyRecord[]> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.chapterDependencies],
    async () => {
      const [chapters, existing] = await Promise.all([
        targetDb.chapters.toArray(),
        targetDb.chapterDependencies.toArray(),
      ]);
      const created = suggestVerifiedDependenciesForChapters(chapters, existing);
      if (created.length > 0) {
        await targetDb.chapterDependencies.bulkPut(created);
      }
      return created;
    }
  );
}

export async function recordPrerequisiteUnlock(
  input: {
    chapterId: string;
    prerequisiteChapterId: string;
    method: PrerequisiteUnlockRecord["method"];
    scorePercent?: number;
    weakConcepts?: string[];
    warningAcknowledged?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<{ unlock: PrerequisiteUnlockRecord; xpAwarded: number }> {
  let unlock!: PrerequisiteUnlockRecord;
  let xpAwarded = 0;

  await targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.prerequisiteUnlocks,
      targetDb.xpTransactions,
      targetDb.progress,
    ],
    async () => {
      const now = new Date().toISOString();
      unlock = {
        id: nextUniqueTxId("unlock"),
        chapterId: input.chapterId,
        prerequisiteChapterId: input.prerequisiteChapterId,
        method: input.method,
        scorePercent: input.scorePercent,
        weakConcepts: input.weakConcepts,
        warningAcknowledged: input.warningAcknowledged,
        unlockedAt: now,
      };
      await targetDb.prerequisiteUnlocks.put(unlock);

      if (input.method === "diagnostic") {
        const targetCh = await targetDb.chapters.get(input.chapterId);
        const res = await grantUniqueXpInTx(targetDb, {
          sourceKey: `diag:${input.chapterId}:${input.prerequisiteChapterId}`,
          sourceType: "diagnostic_pass",
          amount: REWARD_RULES.diagnosticPassXp,
          label: "Prerequisite Diagnostic Passed",
          detail: targetCh ? `Unlocked ${targetCh.title}` : input.chapterId,
          timestamp: now,
        });
        xpAwarded = res.amount;
      }
    }
  );

  return { unlock, xpAwarded };
}

function extractExplicitFourDigitYear(label?: string): number | undefined {
  if (!label) return undefined;
  const match = label.match(/\b(20\d{2})\b/);
  if (!match) return undefined;
  const yr = Number(match[1]);
  return Number.isInteger(yr) && yr >= 2000 && yr <= 2099 ? yr : undefined;
}

/**
 * Guarantees that AI-generated questions can NEVER carry verified PYQ metadata
 * or verification status, and normalizes marks safely into [1, 10].
 */
export function enforceQuestionProvenance(
  question: QuestionRecord,
  existingRecord?: QuestionRecord
): QuestionRecord {
  const safeMarks = Math.max(1, Math.min(10, Math.round(question.marks || 1)));
  // Once stored as AI-generated, a question ID may never be promoted to verified_pyq.
  const lockedAsAi =
    question.sourceType === "ai_generated" ||
    existingRecord?.sourceType === "ai_generated";

  if (lockedAsAi) {
    const clean: QuestionRecord = {
      ...question,
      marks: safeMarks,
      sourceType: "ai_generated",
      sourceNote:
        question.sourceNote?.trim() ||
        "AI-Generated Practice Question (Not an official CBSE question or PYQ)",
      pyqYearLabel: undefined,
      pyqYear: undefined,
      pyqSetLabel: undefined,
      pyqPaperCode: undefined,
      pyqPaperId: undefined,
      sourceUrl: undefined,
      verifiedAt: undefined,
      verificationStatus: undefined,
    };
    return clean;
  }

  if (question.sourceType === "verified_pyq") {
    const parsedYear =
      typeof question.pyqYear === "number" &&
      Number.isInteger(question.pyqYear) &&
      question.pyqYear >= 2000 &&
      question.pyqYear <= 2099
        ? question.pyqYear
        : extractExplicitFourDigitYear(question.pyqYearLabel);
    return {
      ...question,
      marks: safeMarks,
      sourceType: "verified_pyq",
      pyqYear: parsedYear,
      verificationStatus: question.verificationStatus ?? "user_entered",
    };
  }

  return {
    ...question,
    marks: safeMarks,
    sourceType: "manual_local",
    pyqYearLabel: undefined,
    pyqYear: undefined,
    pyqSetLabel: undefined,
    pyqPaperCode: undefined,
    pyqPaperId: undefined,
    verifiedAt: undefined,
  };
}

export async function saveQuestionsToBank(
  questions: QuestionRecord[],
  targetDb: StudyArcDatabase = db
): Promise<void> {
  if (questions.length === 0) return;
  await targetDb.transaction("rw", [targetDb.questions], async () => {
    const existing = await targetDb.questions.bulkGet(questions.map((q) => q.id));
    const sanitized = questions.map((q, idx) =>
      enforceQuestionProvenance(q, existing[idx])
    );
    await targetDb.questions.bulkPut(sanitized);
  });
}

export async function createManualQuestion(
  input: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    topic: string;
    category: QuestionCategory;
    difficulty: QuestionDifficulty;
    marks: number;
    prompt: string;
    options?: string[];
    correctOptionIndex?: number;
    correctAnswerText: string;
    markingScheme: string[];
    explanation: string;
    conceptTags?: string[];
    sourceType?: QuestionRecord["sourceType"];
    sourceNote?: string;
    pyqYearLabel?: string;
    pyqYear?: number;
    pyqSetLabel?: string;
    pyqPaperCode?: string;
    pyqPaperId?: string;
    verificationStatus?: QuestionVerificationStatus;
  },
  targetDb: StudyArcDatabase = db
): Promise<QuestionRecord> {
  const now = new Date().toISOString();
  // Manual creation never allows self-granting official_verified or passing ai_generated as PYQ.
  const isVerifiedPyq = input.sourceType === "verified_pyq";
  const rawRecord: QuestionRecord = {
    id: nextUniqueTxId("q-manual"),
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    topic: input.topic.trim() || input.chapterTitle,
    category: input.category,
    difficulty: input.difficulty,
    marks: Math.max(1, Math.min(10, Math.round(input.marks || 1))),
    prompt: input.prompt.trim(),
    options:
      Array.isArray(input.options) && input.options.filter((o) => o.trim()).length >= 2
        ? input.options.map((o) => o.trim())
        : undefined,
    correctOptionIndex:
      typeof input.correctOptionIndex === "number" ? input.correctOptionIndex : undefined,
    correctAnswerText: input.correctAnswerText.trim(),
    markingScheme:
      input.markingScheme.filter((s) => s.trim()).length > 0
        ? input.markingScheme.filter((s) => s.trim())
        : [input.explanation.trim() || input.correctAnswerText.trim()],
    explanation: input.explanation.trim() || input.correctAnswerText.trim(),
    conceptTags:
      input.conceptTags && input.conceptTags.length > 0
        ? input.conceptTags
        : [input.topic.trim() || input.chapterTitle],
    sourceType: isVerifiedPyq ? "verified_pyq" : "manual_local",
    sourceNote: isVerifiedPyq
      ? input.sourceNote?.trim() || "User-entered CBSE PYQ"
      : input.sourceNote?.trim() || "Manual Question Bank Entry",
    pyqYearLabel: isVerifiedPyq ? input.pyqYearLabel?.trim() || undefined : undefined,
    pyqYear: isVerifiedPyq ? input.pyqYear : undefined,
    pyqSetLabel: isVerifiedPyq ? input.pyqSetLabel?.trim() || undefined : undefined,
    pyqPaperCode: isVerifiedPyq ? input.pyqPaperCode?.trim() || undefined : undefined,
    pyqPaperId: isVerifiedPyq ? input.pyqPaperId : undefined,
    verificationStatus: isVerifiedPyq ? "user_entered" : undefined,
    bookmarked: false,
    createdAt: now,
    updatedAt: now,
  };
  const record = enforceQuestionProvenance(rawRecord);
  await targetDb.questions.put(record);
  return record;
}

export async function toggleQuestionBookmark(
  questionId: string,
  targetDb: StudyArcDatabase = db
): Promise<boolean> {
  return targetDb.transaction("rw", [targetDb.questions], async () => {
    const q = await targetDb.questions.get(questionId);
    if (!q) return false;
    const next = !q.bookmarked;
    await targetDb.questions.put({
      ...q,
      bookmarked: next,
      updatedAt: new Date().toISOString(),
    });
    return next;
  });
}

export interface AssessmentEligibilityDecision {
  xpEligible: boolean;
  countsForProgression: boolean;
  countsForReadiness: boolean;
  xpReason: string;
}

const EXAM_ONLY_MODES = new Set<AssessmentRecord["mode"]>([
  "weekly_test",
  "board_mock",
  "pyq_paper",
]);

/**
 * Explicitly decouples assessment/exam recording from RPG XP and academic progression.
 * - Retakes (`retakeOfAssessmentId` set) preserve independent historical results but earn 0 practice XP.
 * - Future exam modes (`weekly_test`, `board_mock`, `pyq_paper`) default to `xpEligible: false` and `countsForProgression: false` unless explicitly opted in.
 * - Existing practice, diagnostic, and level assessment modes retain their exact P4 XP rules.
 */
export function resolveAssessmentEligibility(
  assessment: Pick<
    AssessmentRecord,
    | "mode"
    | "retakeOfAssessmentId"
    | "xpEligible"
    | "countsForProgression"
    | "countsForReadiness"
  >,
  options?: {
    alreadyRewardedAssessment?: boolean;
    hasPriorSameResult?: boolean;
  }
): AssessmentEligibilityDecision {
  const isExamMode = EXAM_ONLY_MODES.has(assessment.mode);
  const isRetake = Boolean(assessment.retakeOfAssessmentId);

  const countsForProgression =
    assessment.countsForProgression ?? !isExamMode;
  const countsForReadiness = assessment.countsForReadiness ?? true;

  if (assessment.xpEligible === false) {
    return {
      xpEligible: false,
      countsForProgression,
      countsForReadiness,
      xpReason: "xp_disabled_by_policy",
    };
  }
  if (isRetake) {
    return {
      xpEligible: false,
      countsForProgression,
      countsForReadiness,
      xpReason: "retake_no_duplicate_xp",
    };
  }
  if (options?.alreadyRewardedAssessment || options?.hasPriorSameResult) {
    return {
      xpEligible: false,
      countsForProgression,
      countsForReadiness,
      xpReason: "already_rewarded",
    };
  }
  if (isExamMode && assessment.xpEligible !== true) {
    return {
      xpEligible: false,
      countsForProgression,
      countsForReadiness,
      xpReason: "exam_mode_decoupled_from_xp",
    };
  }

  return {
    xpEligible: true,
    countsForProgression,
    countsForReadiness,
    xpReason: "eligible_first_attempt",
  };
}

export async function saveAssessmentOutcome(
  params: {
    assessment: AssessmentRecord;
    attempts: QuestionAttemptRecord[];
    result: AssessmentResultRecord;
    mistakes: MistakeRecord[];
    awardXp?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<{
  xpAwarded: number;
  xpEligible: boolean;
  xpReason: string;
  unlockRecorded?: PrerequisiteUnlockRecord;
}> {
  let xpAwarded = 0;
  let xpEligible = false;
  let xpReason = "eligible_first_attempt";
  let unlockRecorded: PrerequisiteUnlockRecord | undefined;

  await targetDb.transaction(
    "rw",
    [
      targetDb.assessments,
      targetDb.assessmentResults,
      targetDb.questionAttempts,
      targetDb.mistakes,
      targetDb.prerequisiteUnlocks,
      targetDb.xpTransactions,
      targetDb.progress,
      targetDb.chapters,
    ],
    async () => {
      const completedAt = params.result.completedAt || new Date().toISOString();
      const [existingResultForAssessment, existingXpTx] = await Promise.all([
        targetDb.assessmentResults
          .where("assessmentId")
          .equals(params.assessment.id)
          .first(),
        targetDb.xpTransactions
          .where("sourceKey")
          .equals(`assess_xp:${params.assessment.id}`)
          .first(),
      ]);

      const decision = resolveAssessmentEligibility(
        {
          ...params.assessment,
          xpEligible:
            params.awardXp === false ? false : params.assessment.xpEligible,
        },
        {
          alreadyRewardedAssessment: Boolean(existingXpTx),
          hasPriorSameResult: Boolean(existingResultForAssessment),
        }
      );
      xpEligible = decision.xpEligible;
      xpReason = decision.xpReason;

      await targetDb.assessments.put({
        ...params.assessment,
        xpEligible: decision.xpEligible,
        countsForProgression: decision.countsForProgression,
        countsForReadiness: decision.countsForReadiness,
        status: "completed",
        completedAt,
      });
      await targetDb.assessmentResults.put({
        ...params.result,
        xpEligible: decision.xpEligible,
        countsForProgression: decision.countsForProgression,
        countsForReadiness: decision.countsForReadiness,
        attemptNumber: params.result.attemptNumber ?? params.assessment.attemptNumber,
        retakeOfAssessmentId:
          params.result.retakeOfAssessmentId ??
          params.assessment.retakeOfAssessmentId,
      });
      if (params.attempts.length > 0) {
        await targetDb.questionAttempts.bulkPut(params.attempts);
      }
      if (params.mistakes.length > 0) {
        await targetDb.mistakes.bulkPut(params.mistakes);
      }

      if (decision.xpEligible) {
        const practiceXp = Math.min(
          80,
          params.result.correctCount * REWARD_RULES.questionPracticeCorrectXp
        );
        if (practiceXp > 0) {
          const res = await grantUniqueXpInTx(targetDb, {
            sourceKey: `assess_xp:${params.assessment.id}`,
            sourceType: "question_practice",
            amount: practiceXp,
            label: `Question Forge · ${params.assessment.title}`,
            detail: `${params.result.correctCount}/${params.result.totalQuestions} correct (${params.result.scorePercent}%)`,
            timestamp: completedAt,
          });
          xpAwarded += res.amount;
        }
      }

      if (
        decision.countsForProgression &&
        params.assessment.mode === "diagnostic" &&
        params.result.passed &&
        params.assessment.targetChapterId &&
        params.assessment.prerequisiteChapterId
      ) {
        unlockRecorded = {
          id: nextUniqueTxId("unlock"),
          chapterId: params.assessment.targetChapterId,
          prerequisiteChapterId: params.assessment.prerequisiteChapterId,
          method: "diagnostic",
          scorePercent: params.result.scorePercent,
          weakConcepts: params.result.weakTopics,
          unlockedAt: completedAt,
        };
        await targetDb.prerequisiteUnlocks.put(unlockRecorded);
        const targetCh = await targetDb.chapters.get(params.assessment.targetChapterId);
        const diagRes = await grantUniqueXpInTx(targetDb, {
          sourceKey: `diag:${params.assessment.targetChapterId}:${params.assessment.prerequisiteChapterId}`,
          sourceType: "diagnostic_pass",
          amount: REWARD_RULES.diagnosticPassXp,
          label: "Prerequisite Diagnostic Passed",
          detail: targetCh
            ? `Unlocked ${targetCh.title} (${params.result.scorePercent}%)`
            : `${params.result.scorePercent}%`,
          timestamp: completedAt,
        });
        xpAwarded += diagRes.amount;
      }

      if (
        decision.countsForProgression &&
        params.assessment.mode === "level_assessment" &&
        params.result.passed &&
        params.assessment.targetLevel
      ) {
        const lvlRes = await grantUniqueXpInTx(targetDb, {
          sourceKey: `level_assess:${params.assessment.targetLevel}`,
          sourceType: "level_assessment_pass",
          amount: REWARD_RULES.levelAssessmentPassXp,
          label: `Academic Level ${params.assessment.targetLevel} Assessment Passed`,
          detail: `${params.result.scorePercent}% score`,
          timestamp: completedAt,
        });
        xpAwarded += lvlRes.amount;
      }
    }
  );

  return { xpAwarded, xpEligible, xpReason, unlockRecorded };
}

export async function markMistakeCorrected(
  mistakeId: string,
  corrected: boolean,
  targetDb: StudyArcDatabase = db
): Promise<MistakeRecord | undefined> {
  return targetDb.transaction("rw", [targetDb.mistakes], async () => {
    const m = await targetDb.mistakes.get(mistakeId);
    if (!m) return undefined;
    const updated: MistakeRecord = {
      ...m,
      corrected,
      correctedAt: corrected ? new Date().toISOString() : null,
    };
    await targetDb.mistakes.put(updated);
    return updated;
  });
}
