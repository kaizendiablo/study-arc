import type {
  ChapterRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectRecord,
} from "../types";
import { selectOfflineQuestions } from "./questionRepository";

export interface QuestionGenerationRequest {
  subject: SubjectRecord;
  chapter: ChapterRecord;
  topic?: string;
  difficulty: QuestionDifficulty | "Mixed";
  category: QuestionCategory | "Mixed";
  count: number;
  storedQuestions: QuestionRecord[];
}

export interface QuestionGenerationOutcome {
  questions: QuestionRecord[];
  source: "ai_generated" | "offline_fallback";
  aiAttempted: boolean;
  aiSucceeded: boolean;
  notice: string;
}

/**
 * Generates questions using the server-side Gemini endpoint when configured.
 * If AI is unavailable or returns an error, honestly falls back to stored/local questions
 * without fabricating AI success or official CBSE PYQ provenance.
 */
export async function generatePracticeQuestions(
  req: QuestionGenerationRequest
): Promise<QuestionGenerationOutcome> {
  const safeCount = Math.min(10, Math.max(1, Math.round(req.count)));

  try {
    const res = await fetch("/api/ai/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subjectId: req.subject.id,
        subjectName: `${req.subject.name} (Code ${req.subject.code})`,
        chapterId: req.chapter.id,
        chapterTitle: req.chapter.title,
        topic: req.topic?.trim() || undefined,
        difficulty: req.difficulty,
        category: req.category,
        count: safeCount,
      }),
    });

    const data = (await res.json()) as {
      questions?: Array<{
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
        conceptTags: string[];
      }>;
      error?: string;
    };

    if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error(
        data.error || "AI Question Generator is currently unavailable."
      );
    }

    const now = new Date().toISOString();
    const generated: QuestionRecord[] = data.questions.map((item, idx) => ({
      id: `q-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      subjectId: req.subject.id,
      chapterId: req.chapter.id,
      chapterTitle: req.chapter.title,
      topic: item.topic?.trim() || req.topic?.trim() || req.chapter.title,
      category: item.category || (req.category === "Mixed" ? "MCQ" : req.category),
      difficulty:
        item.difficulty || (req.difficulty === "Mixed" ? "Medium" : req.difficulty),
      marks: Math.max(1, Math.min(8, Math.round(item.marks || 1))),
      prompt: item.prompt,
      options:
        Array.isArray(item.options) && item.options.length >= 2
          ? item.options
          : undefined,
      correctOptionIndex:
        typeof item.correctOptionIndex === "number"
          ? item.correctOptionIndex
          : undefined,
      correctAnswerText: item.correctAnswerText,
      markingScheme:
        Array.isArray(item.markingScheme) && item.markingScheme.length > 0
          ? item.markingScheme
          : [item.explanation],
      explanation: item.explanation,
      conceptTags:
        Array.isArray(item.conceptTags) && item.conceptTags.length > 0
          ? item.conceptTags
          : [req.chapter.title],
      sourceType: "ai_generated",
      sourceNote:
        "AI-Generated Practice Question (Not an official CBSE question or PYQ)",
      pyqYearLabel: undefined,
      pyqYear: undefined,
      pyqSetLabel: undefined,
      pyqPaperCode: undefined,
      pyqPaperId: undefined,
      verificationStatus: undefined,
      verifiedAt: undefined,
      bookmarked: false,
      createdAt: now,
      updatedAt: now,
    }));

    return {
      questions: generated,
      source: "ai_generated",
      aiAttempted: true,
      aiSucceeded: true,
      notice: `Generated ${generated.length} AI practice question${generated.length === 1 ? "" : "s"} for ${req.chapter.title}. Marked strictly as AI-generated.`,
    };
  } catch (err) {
    const fallbackQuestions = selectOfflineQuestions({
      storedQuestions: req.storedQuestions,
      subjectId: req.subject.id,
      chapterId: req.chapter.id,
      difficulty: req.difficulty,
      category: req.category,
      topicQuery: req.topic,
      count: safeCount,
    });

    const reason =
      err instanceof Error ? err.message : "AI service could not be reached.";

    return {
      questions: fallbackQuestions,
      source: "offline_fallback",
      aiAttempted: true,
      aiSucceeded: false,
      notice: `AI generation unavailable (${reason}). Loaded ${fallbackQuestions.length} offline/local bank question${fallbackQuestions.length === 1 ? "" : "s"} instead.`,
    };
  }
}
