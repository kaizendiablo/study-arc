import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Send, Sparkles, XCircle } from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type { ChapterRecord, QuizQuestion, SubjectId, SubjectRecord } from "../types";

interface AiLabViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  initialChapter: ChapterRecord | null;
  onAwardQuizXp: (xp: number, detail: string) => void;
}

type LabMode = "tutor" | "quiz";
type TutorStyle = "concept" | "derivation" | "marking";
type QuizDifficulty = "Foundation" | "Board Standard" | "HOTS";

const SAMPLE_PROMPTS: Record<SubjectId, string> = {
  physics: "Derive the expression for electric field on the axial line of an electric dipole and state its direction.",
  chemistry: "Explain why haloarenes are much less reactive than haloalkanes towards nucleophilic substitution reactions.",
  mathematics: "Explain how to check differentiability of f(x) = |x - 2| at x = 2 with proper CBSE board steps.",
  computer_science: "Write a Python function using csv.reader to count rows where Marks > 80 and explain newline='' usage.",
  english: "Give a CBSE 5-mark board answer structure for the theme of linguistic chauvinism in 'The Last Lesson'.",
  physical_education: "Explain the procedure, benefits, and contraindications of Bhujangasana for preventing obesity and asthma.",
};

export const AiLabView: React.FC<AiLabViewProps> = ({
  subjects,
  chapters,
  initialChapter,
  onAwardQuizXp,
}) => {
  const fallback = initialChapter ?? chapters[0];
  const [labMode, setLabMode] = useState<LabMode>("tutor");
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>(
    fallback?.subjectId ?? "physics"
  );
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    fallback?.id ?? ""
  );

  // Tutor state
  const [tutorStyle, setTutorStyle] = useState<TutorStyle>("concept");
  const [questionInput, setQuestionInput] = useState<string>("");
  const [tutorLoading, setTutorLoading] = useState<boolean>(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [tutorAnswer, setTutorAnswer] = useState<string | null>(null);

  // Quiz state
  const [quizDifficulty, setQuizDifficulty] =
    useState<QuizDifficulty>("Board Standard");
  const [quizCount, setQuizCount] = useState<number>(3);
  const [quizLoading, setQuizLoading] = useState<boolean>(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState<boolean>(false);

  useEffect(() => {
    if (initialChapter) {
      setSelectedSubject(initialChapter.subjectId);
      setSelectedChapterId(initialChapter.id);
    }
  }, [initialChapter]);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === selectedSubject),
    [chapters, selectedSubject]
  );

  const activeChapter = useMemo(
    () =>
      subjectChapters.find((c) => c.id === selectedChapterId) ??
      subjectChapters[0] ??
      chapters[0],
    [subjectChapters, selectedChapterId, chapters]
  );

  const activeSubject = getSubjectById(
    activeChapter?.subjectId ?? selectedSubject,
    subjects
  );

  const handleSubjectChange = (subjId: SubjectId) => {
    setSelectedSubject(subjId);
    const first = chapters.find((c) => c.subjectId === subjId);
    if (first) setSelectedChapterId(first.id);
  };

  const handleAskTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionInput.trim()) return;
    setTutorLoading(true);
    setTutorError(null);

    try {
      const res = await fetch("/api/ai/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: `${activeSubject.name} (CBSE Class 12 Code ${activeSubject.code})`,
          chapter: activeChapter.title,
          question: questionInput.trim(),
          mode: tutorStyle,
        }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Unable to reach AI Tutor.");
      }
      setTutorAnswer(data.answer ?? "");
    } catch (err) {
      setTutorError(
        err instanceof Error ? err.message : "Failed to fetch AI Tutor answer."
      );
    } finally {
      setTutorLoading(false);
    }
  };

  const handleGenerateQuiz = async () => {
    setQuizLoading(true);
    setQuizError(null);
    setQuestions([]);
    setAnswers({});
    setQuizSubmitted(false);

    try {
      const res = await fetch("/api/ai/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: `${activeSubject.name} (${activeSubject.code})`,
          chapter: activeChapter.title,
          count: quizCount,
          difficulty: quizDifficulty,
        }),
      });
      const data = (await res.json()) as {
        questions?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Unable to generate quiz.");
      }
      setQuestions(data.questions ?? []);
    } catch (err) {
      setQuizError(
        err instanceof Error ? err.message : "Failed to generate practice quiz."
      );
    } finally {
      setQuizLoading(false);
    }
  };

  const handleSubmitQuiz = () => {
    if (quizSubmitted || questions.length === 0) return;
    let correct = 0;
    questions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) correct += 1;
    });
    setQuizSubmitted(true);
    const earnedXp = Math.max(10, correct * 15);
    onAwardQuizXp(
      earnedXp,
      `${activeSubject.shortName} · ${correct}/${questions.length} on ${activeChapter.title}`
    );
  };

  const correctCount = questions.reduce(
    (sum, q, idx) => (answers[idx] === q.correctIndex ? sum + 1 : sum),
    0
  );

  return (
    <div className="space-y-6">
      {/* Lab Header & Subject Context */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              AI Tutor & Board Quiz Lab
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              NCERT-grounded concept explanations, derivations, and scored CBSE practice quizzes
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setLabMode("tutor")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                labMode === "tutor"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Doubt & Derivation Coach
            </button>
            <button
              type="button"
              onClick={() => setLabMode("quiz")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                labMode === "quiz"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              Board MCQ Generator
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Subject
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => handleSubjectChange(e.target.value as SubjectId)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Chapter Context
            </label>
            <select
              value={activeChapter?.id ?? ""}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
            >
              {subjectChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {labMode === "tutor" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAskTutor}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4 self-start"
          >
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Explanation Mode
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { id: "concept", label: "Concept" },
                    { id: "derivation", label: "Derivation" },
                    { id: "marking", label: "Marking Key" },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setTutorStyle(mode.id)}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      tutorStyle === mode.id
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                        : "text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Your Question or Topic
                </label>
                <button
                  type="button"
                  onClick={() => setQuestionInput(SAMPLE_PROMPTS[selectedSubject])}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  Use sample prompt
                </button>
              </div>
              <textarea
                rows={5}
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                placeholder={`Ask anything about ${activeChapter?.title ?? activeSubject.name}...`}
                className="w-full px-3 py-2.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
              />
            </div>

            <button
              type="submit"
              disabled={tutorLoading || !questionInput.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white transition-colors"
            >
              {tutorLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Thinking...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Ask CBSE Tutor</span>
                </>
              )}
            </button>
          </form>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 min-h-[320px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {activeSubject.name} · {activeChapter?.title ?? "General"}
              </span>
            </div>

            {tutorError ? (
              <div className="mt-4 p-4 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200">
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <p>{tutorError}</p>
              </div>
            ) : tutorLoading ? (
              <div className="py-16 flex flex-col items-center justify-center text-sm text-slate-500 dark:text-slate-400 gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
                <span>Preparing NCERT-aligned explanation...</span>
              </div>
            ) : tutorAnswer ? (
              <div className="mt-4 text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                {tutorAnswer}
              </div>
            ) : (
              <div className="py-16 text-center space-y-2">
                <Sparkles className="w-5 h-5 mx-auto text-slate-400" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Ask a CBSE Class 12 doubt to get started
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Get step-by-step derivations, NCERT definitions, Python/SQL solutions, or board marking scheme checklists.
                </p>
              </div>
            )}
          </section>
        </div>
      ) : (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Difficulty
                </label>
                <select
                  value={quizDifficulty}
                  onChange={(e) =>
                    setQuizDifficulty(e.target.value as QuizDifficulty)
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="Foundation">Foundation (NCERT)</option>
                  <option value="Board Standard">Board Standard</option>
                  <option value="HOTS">HOTS & Assertion-Reason</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Questions
                </label>
                <select
                  value={quizCount}
                  onChange={(e) => setQuizCount(Number(e.target.value))}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 font-mono"
                >
                  <option value={3}>3 MCQs</option>
                  <option value={5}>5 MCQs</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateQuiz}
              disabled={quizLoading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
            >
              {quizLoading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Generating Quiz...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Practice Quiz</span>
                </>
              )}
            </button>
          </div>

          {quizError ? (
            <div className="p-4 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <p>{quizError}</p>
            </div>
          ) : quizLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-sm text-slate-500 dark:text-slate-400 gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
              <span>Drafting CBSE board MCQs for {activeChapter.title}...</span>
            </div>
          ) : questions.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Ready to test your mastery of {activeChapter.title}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Generate a short board-level MCQ drill and earn +15 XP for every correct answer.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {questions.map((q, qIdx) => {
                const chosen = answers[qIdx];
                return (
                  <div
                    key={qIdx}
                    className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums font-semibold">
                        Question {qIdx + 1} of {questions.length}
                      </span>
                      <span>{q.questionType}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {q.question}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {q.options.map((opt, oIdx) => {
                        const isSelected = chosen === oIdx;
                        const isCorrectOption = q.correctIndex === oIdx;
                        let optionStyle =
                          "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300";

                        if (quizSubmitted) {
                          if (isCorrectOption) {
                            optionStyle =
                              "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200";
                          } else if (isSelected && !isCorrectOption) {
                            optionStyle =
                              "bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200";
                          }
                        } else if (isSelected) {
                          optionStyle =
                            "bg-teal-50 dark:bg-teal-950/40 border-teal-600 text-teal-900 dark:text-teal-100";
                        }

                        return (
                          <button
                            key={oIdx}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))
                            }
                            className={`text-left px-3.5 py-2.5 rounded-lg border text-xs transition-colors flex items-center justify-between gap-2 ${optionStyle}`}
                          >
                            <span>{opt}</span>
                            {quizSubmitted && isCorrectOption ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : quizSubmitted && isSelected && !isCorrectOption ? (
                              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted ? (
                      <div className="pt-2 text-xs text-slate-600 dark:text-slate-300 border-t border-slate-200 dark:border-slate-800">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Explanation:{" "}
                        </span>
                        {q.explanation}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                {quizSubmitted ? (
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                    Score: {correctCount}/{questions.length} · Earned +
                    {Math.max(10, correctCount * 15)} XP
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {Object.keys(answers).length}/{questions.length} answered
                  </div>
                )}

                {!quizSubmitted ? (
                  <button
                    type="button"
                    disabled={Object.keys(answers).length < questions.length}
                    onClick={handleSubmitQuiz}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white transition-colors"
                  >
                    Submit & Claim XP
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleGenerateQuiz}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    New Practice Set
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
