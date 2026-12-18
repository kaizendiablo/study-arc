import type {
  AcademicLevelNumber,
  AssessmentMode,
  AssessmentRecord,
  AssessmentResultRecord,
  MistakeCategory,
  MistakeRecord,
  QuestionAttemptRecord,
  QuestionRecord,
  SubjectId,
} from "../types";
import {
  evaluateDescriptiveQuestion,
  evaluateObjectiveQuestion,
  isObjectiveQuestion,
} from "./questionEvaluator";

export interface DraftAnswerMap {
  [questionId: string]: {
    selectedOptionIndex?: number;
    studentAnswer?: string;
    mistakeCategory?: MistakeCategory;
  };
}

export function inferMistakeCategory(question: QuestionRecord): MistakeCategory {
  if (question.category === "Numerical Problem") return "Calculation error";
  if (question.category === "Programming") return "Programming or syntax error";
  if (question.category === "Derivation") return "Formula error";
  if (question.category === "Long Answer" || question.category === "Short Answer") {
    return "Incomplete answer";
  }
  return "Conceptual error";
}

export function buildAssessmentRecord(params: {
  title: string;
  mode: AssessmentMode;
  subjectId: SubjectId | "all";
  chapterId?: string;
  prerequisiteChapterId?: string;
  targetChapterId?: string;
  targetLevel?: AcademicLevelNumber;
  questions: QuestionRecord[];
  timeLimitMinutes?: number;
  passPercent?: number;
}): AssessmentRecord {
  return {
    id: `assess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: params.title,
    mode: params.mode,
    subjectId: params.subjectId,
    chapterId: params.chapterId,
    prerequisiteChapterId: params.prerequisiteChapterId,
    targetChapterId: params.targetChapterId,
    targetLevel: params.targetLevel,
    questionIds: params.questions.map((q) => q.id),
    timeLimitMinutes: params.timeLimitMinutes,
    passPercent: params.passPercent ?? 60,
    status: "in_progress",
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
}

export async function gradeAssessmentSubmission(params: {
  assessment: AssessmentRecord;
  questions: QuestionRecord[];
  answers: DraftAnswerMap;
  durationSeconds: number;
}): Promise<{
  attempts: QuestionAttemptRecord[];
  result: AssessmentResultRecord;
  mistakes: MistakeRecord[];
}> {
  const now = new Date().toISOString();
  const attempts: QuestionAttemptRecord[] = [];
  const mistakes: MistakeRecord[] = [];
  const weakTopicCounts = new Map<string, number>();

  let totalMarksAwarded = 0;
  let totalMaxMarks = 0;
  let correctCount = 0;
  const perQuestionSeconds = Math.max(
    5,
    Math.round(params.durationSeconds / Math.max(1, params.questions.length))
  );

  for (const q of params.questions) {
    const draft = params.answers[q.id] ?? {};
    const objective = isObjectiveQuestion(q);

    const evaluation = objective
      ? evaluateObjectiveQuestion(q, draft.selectedOptionIndex)
      : await evaluateDescriptiveQuestion(q, draft.studentAnswer ?? "");

    const isCorrect =
      evaluation.isCorrect ??
      evaluation.marksAwarded / Math.max(1, evaluation.maxMarks) >= 0.65;

    totalMarksAwarded += evaluation.marksAwarded;
    totalMaxMarks += evaluation.maxMarks;
    if (isCorrect) correctCount += 1;

    const studentAnswerText = objective
      ? typeof draft.selectedOptionIndex === "number"
        ? q.options?.[draft.selectedOptionIndex] ?? "No selection"
        : "No selection"
      : (draft.studentAnswer ?? "").trim() || "(Blank response)";

    const attemptId = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const attempt: QuestionAttemptRecord = {
      id: attemptId,
      questionId: q.id,
      subjectId: q.subjectId,
      chapterId: q.chapterId,
      topic: q.topic,
      category: q.category,
      difficulty: q.difficulty,
      assessmentId: params.assessment.id,
      studentAnswer: studentAnswerText,
      selectedOptionIndex: draft.selectedOptionIndex,
      isCorrect,
      marksAwarded: evaluation.marksAwarded,
      maxMarks: evaluation.maxMarks,
      evaluation,
      timeSpentSeconds: perQuestionSeconds,
      attemptedAt: now,
    };
    attempts.push(attempt);

    if (!isCorrect) {
      weakTopicCounts.set(q.topic, (weakTopicCounts.get(q.topic) ?? 0) + 1);
      mistakes.push({
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        subjectId: q.subjectId,
        chapterId: q.chapterId,
        chapterTitle: q.chapterTitle,
        topic: q.topic,
        questionId: q.id,
        questionPrompt: q.prompt,
        attemptId,
        category: draft.mistakeCategory ?? inferMistakeCategory(q),
        studentAnswer: studentAnswerText,
        correctAnswerOrExplanation: `${q.correctAnswerText} — ${q.explanation}`,
        corrected: false,
        correctedAt: null,
        createdAt: now,
      });
    }
  }

  const scorePercent =
    totalMaxMarks > 0 ? Math.round((totalMarksAwarded / totalMaxMarks) * 100) : 0;
  const passed = scorePercent >= params.assessment.passPercent;

  const weakTopics = Array.from(weakTopicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t);

  const result: AssessmentResultRecord = {
    id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    assessmentId: params.assessment.id,
    mode: params.assessment.mode,
    subjectId: params.assessment.subjectId,
    chapterId: params.assessment.chapterId,
    prerequisiteChapterId: params.assessment.prerequisiteChapterId,
    targetChapterId: params.assessment.targetChapterId,
    targetLevel: params.assessment.targetLevel,
    totalQuestions: params.questions.length,
    correctCount,
    marksAwarded: Math.round(totalMarksAwarded * 10) / 10,
    maxMarks: totalMaxMarks,
    scorePercent,
    passed,
    weakTopics,
    durationSeconds: Math.max(1, Math.round(params.durationSeconds)),
    completedAt: now,
  };

  return { attempts, result, mistakes };
}
