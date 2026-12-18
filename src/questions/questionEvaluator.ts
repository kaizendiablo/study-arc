import type { EvaluationResult, QuestionRecord } from "../types";

export function isObjectiveQuestion(question: QuestionRecord): boolean {
  return (
    Array.isArray(question.options) &&
    question.options.length >= 2 &&
    typeof question.correctOptionIndex === "number"
  );
}

/**
 * Deterministic checking for objective questions (MCQ / Assertion & Reason).
 */
export function evaluateObjectiveQuestion(
  question: QuestionRecord,
  selectedOptionIndex: number | undefined
): EvaluationResult {
  const maxMarks = Math.max(1, question.marks || 1);
  const expectedIndex = question.correctOptionIndex ?? 0;
  const isCorrect =
    typeof selectedOptionIndex === "number" && selectedOptionIndex === expectedIndex;

  return {
    isCorrect,
    marksAwarded: isCorrect ? maxMarks : 0,
    maxMarks,
    expectedPoints: question.markingScheme,
    missingConcepts: isCorrect ? [] : question.conceptTags,
    calculationErrors: [],
    incorrectReasoning: isCorrect
      ? []
      : [
          selectedOptionIndex === undefined
            ? "No option selected."
            : `Selected "${question.options?.[selectedOptionIndex] ?? "Option"}" instead of "${question.options?.[expectedIndex] ?? question.correctAnswerText}".`,
        ],
    suggestedCorrection: question.explanation,
    modelAnswer: question.correctAnswerText,
    evaluationMode: "deterministic",
    confidenceLabel: "Deterministic Objective Check (100% exact)",
  };
}

/**
 * Evaluates descriptive answers using AI-assisted server endpoint,
 * with honest deterministic keyword-rubric fallback when AI/network is unavailable.
 */
export async function evaluateDescriptiveQuestion(
  question: QuestionRecord,
  studentAnswer: string
): Promise<EvaluationResult> {
  const trimmed = studentAnswer.trim();
  const maxMarks = Math.max(1, question.marks || 2);

  if (!trimmed) {
    return {
      isCorrect: false,
      marksAwarded: 0,
      maxMarks,
      expectedPoints: question.markingScheme,
      missingConcepts: question.conceptTags,
      calculationErrors: [],
      incorrectReasoning: ["No written response submitted."],
      suggestedCorrection: question.explanation,
      modelAnswer: question.correctAnswerText,
      evaluationMode: "deterministic",
      confidenceLabel: "Empty submission (0 marks)",
    };
  }

  try {
    const res = await fetch("/api/ai/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: question.subjectId,
        chapterTitle: question.chapterTitle,
        category: question.category,
        maxMarks,
        prompt: question.prompt,
        markingScheme: question.markingScheme,
        modelAnswer: question.correctAnswerText,
        studentAnswer: trimmed,
      }),
    });

    const data = (await res.json()) as {
      marksAwarded?: number;
      expectedPoints?: string[];
      missingConcepts?: string[];
      calculationErrors?: string[];
      incorrectReasoning?: string[];
      suggestedCorrection?: string;
      confidence?: "High" | "Medium" | "Low";
      error?: string;
    };

    if (!res.ok || typeof data.marksAwarded !== "number") {
      throw new Error(data.error || "AI evaluation unavailable");
    }

    const awarded = Math.max(0, Math.min(maxMarks, Number(data.marksAwarded)));
    const passRatio = awarded / maxMarks;

    return {
      isCorrect: passRatio >= 0.65,
      marksAwarded: Math.round(awarded * 10) / 10,
      maxMarks,
      expectedPoints:
        data.expectedPoints && data.expectedPoints.length > 0
          ? data.expectedPoints
          : question.markingScheme,
      missingConcepts: data.missingConcepts ?? [],
      calculationErrors: data.calculationErrors ?? [],
      incorrectReasoning: data.incorrectReasoning ?? [],
      suggestedCorrection: data.suggestedCorrection || question.explanation,
      modelAnswer: question.correctAnswerText,
      evaluationMode: "ai_assisted",
      confidenceLabel: `AI-assisted evaluation (${data.confidence ?? "Medium"} confidence)`,
      disclaimer:
        "AI-assisted evaluation is an educational estimate and is NOT equivalent to official CBSE examiner marking.",
    };
  } catch {
    // Honest offline deterministic keyword/checkpoint fallback
    const lowerAnswer = trimmed.toLowerCase();
    const referenceTokens = Array.from(
      new Set(
        [...question.markingScheme, ...question.conceptTags]
          .join(" ")
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length >= 4)
      )
    );

    const matchedTokens = referenceTokens.filter((tok) =>
      lowerAnswer.includes(tok)
    );
    const missingConcepts = question.conceptTags.filter(
      (tag) => !lowerAnswer.includes(tag.toLowerCase())
    );

    const coverage =
      referenceTokens.length > 0
        ? matchedTokens.length / Math.min(6, referenceTokens.length)
        : trimmed.length >= 40
          ? 0.7
          : 0.4;
    const rawMarks = Math.round(Math.min(1, coverage) * maxMarks * 2) / 2;

    return {
      isCorrect: rawMarks / maxMarks >= 0.6,
      marksAwarded: Math.max(0, Math.min(maxMarks, rawMarks)),
      maxMarks,
      expectedPoints: question.markingScheme,
      missingConcepts,
      calculationErrors: [],
      incorrectReasoning: [],
      suggestedCorrection: question.explanation,
      modelAnswer: question.correctAnswerText,
      evaluationMode: "rubric_fallback",
      confidenceLabel:
        "Offline Rubric Estimate (AI unavailable — review model answer carefully)",
      disclaimer:
        "Offline checkpoint match only; compare your response directly against the expected value points below.",
    };
  }
}
