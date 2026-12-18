import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Clock,
  FilePlus2,
  History,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import {
  createManualQuestion,
  markMistakeCorrected,
  saveAssessmentOutcome,
  saveQuestionsToBank,
  toggleQuestionBookmark,
} from "../db/studyArcDb";
import {
  type DraftAnswerMap,
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../questions/assessmentEngine";
import { isObjectiveQuestion } from "../questions/questionEvaluator";
import { generatePracticeQuestions } from "../questions/questionGenerator";
import {
  ALL_QUESTION_CATEGORIES,
  ALL_QUESTION_DIFFICULTIES,
  selectOfflineQuestions,
} from "../questions/questionRepository";
import type {
  AcademicLevelNumber,
  AssessmentMode,
  AssessmentResultRecord,
  ChapterRecord,
  MistakeCategory,
  MistakeRecord,
  QuestionAttemptRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  QuestionSourceType,
  SubjectId,
  SubjectRecord,
} from "../types";
import { getSubjectVisualTheme } from "../utils/subjectTheme";

export interface QuestionForgeLaunchContext {
  key: number;
  subjectId?: SubjectId;
  chapterId?: string;
  topic?: string;
  mode?: AssessmentMode;
  targetLevel?: AcademicLevelNumber;
}

interface QuestionForgeViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  questions: QuestionRecord[];
  attempts: QuestionAttemptRecord[];
  assessmentResults: AssessmentResultRecord[];
  mistakes: MistakeRecord[];
  launchContext: QuestionForgeLaunchContext | null;
}

const PRACTICE_MODES: Array<{ id: AssessmentMode; label: string; desc: string }> = [
  {
    id: "chapter_practice",
    label: "Chapter Practice",
    desc: "Targeted practice anchored to a single chapter",
  },
  {
    id: "topic_practice",
    label: "Topic Practice",
    desc: "Narrow down to a weak or specific sub-topic",
  },
  {
    id: "mixed_practice",
    label: "Mixed Subject",
    desc: "Cross-chapter mixed drill across a subject",
  },
  {
    id: "timed_practice",
    label: "Timed Practice",
    desc: "Countdown timer simulating board pacing",
  },
  {
    id: "diagnostic",
    label: "Diagnostic Check",
    desc: "Conceptual readiness diagnostic",
  },
  {
    id: "level_assessment",
    label: "Level Assessment",
    desc: "Qualification check for Hybrid Academic Level",
  },
];

const MISTAKE_CATEGORIES: MistakeCategory[] = [
  "Conceptual error",
  "Calculation error",
  "Formula error",
  "Misreading the question",
  "Incomplete answer",
  "Time management",
  "Programming or syntax error",
];

function sourceBadgeLabel(source: QuestionSourceType, pyqYear?: string): string {
  switch (source) {
    case "ai_generated":
      return "AI-Generated Practice";
    case "verified_pyq":
      return pyqYear ? `Verified PYQ (${pyqYear})` : "Verified CBSE PYQ";
    case "manual_local":
      return "Local / Manual Practice";
  }
}

export const QuestionForgeView: React.FC<QuestionForgeViewProps> = ({
  snapshot,
  subjects,
  chapters,
  questions,
  attempts,
  assessmentResults,
  mistakes,
  launchContext,
}) => {
  const [subTab, setSubTab] = useState<"forge" | "mistakes" | "history">("forge");

  // Filter / Setup Controls
  const [mode, setMode] = useState<AssessmentMode>("chapter_practice");
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | "all">("physics");
  const [chapterId, setChapterId] = useState<string>("");
  const [topicQuery, setTopicQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<QuestionCategory | "Mixed">(
    "Mixed"
  );
  const [difficultyFilter, setDifficultyFilter] = useState<
    QuestionDifficulty | "Mixed"
  >("Medium");
  const [questionCount, setQuestionCount] = useState<number>(4);
  const [timedMinutes, setTimedMinutes] = useState<number>(15);
  const [targetLevel, setTargetLevel] = useState<AcademicLevelNumber>(
    (snapshot.progression.nextLevel ?? 2) as AcademicLevelNumber
  );
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);

  // Active Practice / Assessment Session
  const [activeQuestions, setActiveQuestions] = useState<QuestionRecord[]>([]);
  const [answers, setAnswers] = useState<DraftAnswerMap>({});
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submissionOutcome, setSubmissionOutcome] = useState<{
    result: AssessmentResultRecord;
    attempts: QuestionAttemptRecord[];
    mistakes: MistakeRecord[];
    xpAwarded: number;
  } | null>(null);

  // Mistake Notebook filter
  const [mistakeCatFilter, setMistakeCatFilter] = useState<MistakeCategory | "all">(
    "all"
  );
  const [mistakeStatusFilter, setMistakeStatusFilter] = useState<
    "open" | "corrected" | "all"
  >("open");

  // Manual Question Creator modal
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [mTopic, setMTopic] = useState("");
  const [mCategory, setMCategory] = useState<QuestionCategory>("MCQ");
  const [mDifficulty, setMDifficulty] = useState<QuestionDifficulty>("Medium");
  const [mMarks, setMMarks] = useState(1);
  const [mPrompt, setMPrompt] = useState("");
  const [mOpt0, setMOpt0] = useState("");
  const [mOpt1, setMOpt1] = useState("");
  const [mOpt2, setMOpt2] = useState("");
  const [mOpt3, setMOpt3] = useState("");
  const [mCorrectIdx, setMCorrectIdx] = useState(0);
  const [mAnswerText, setMAnswerText] = useState("");
  const [mExplanation, setMExplanation] = useState("");
  const [mSourceType, setMSourceType] = useState<"manual_local" | "verified_pyq">(
    "manual_local"
  );
  const [mPyqYear, setMPyqYear] = useState("");
  const [mError, setMError] = useState<string | null>(null);

  // Sync launch context from Dashboard / Syllabus / Academic Level View
  useEffect(() => {
    if (!launchContext) return;
    setSubTab("forge");
    if (launchContext.subjectId) setSubjectFilter(launchContext.subjectId);
    if (launchContext.chapterId) setChapterId(launchContext.chapterId);
    if (launchContext.topic !== undefined) setTopicQuery(launchContext.topic);
    if (launchContext.mode) setMode(launchContext.mode);
    if (launchContext.targetLevel) setTargetLevel(launchContext.targetLevel);
    setSubmissionOutcome(null);
    setActiveQuestions([]);
  }, [launchContext]);

  const scopedChapters = useMemo(() => {
    if (subjectFilter === "all") return chapters;
    return chapters.filter((c) => c.subjectId === subjectFilter);
  }, [chapters, subjectFilter]);

  const activeChapter = useMemo(() => {
    return (
      scopedChapters.find((c) => c.id === chapterId) ??
      scopedChapters[0] ??
      chapters[0]
    );
  }, [scopedChapters, chapterId, chapters]);

  // Countdown tick for timed practice & level assessment
  useEffect(() => {
    if (
      activeQuestions.length === 0 ||
      submissionOutcome ||
      secondsLeft === null ||
      secondsLeft <= 0
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev !== null && prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuestions.length, submissionOutcome, secondsLeft]);

  const filteredBankQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (subjectFilter !== "all" && q.subjectId !== subjectFilter) return false;
      if (
        (mode === "chapter_practice" || mode === "topic_practice") &&
        activeChapter &&
        q.chapterId !== activeChapter.id
      ) {
        // Still allow subject bank if user hasn't populated chapter yet
      }
      if (bookmarkedOnly && !q.bookmarked) return false;
      if (difficultyFilter !== "Mixed" && q.difficulty !== difficultyFilter) {
        return false;
      }
      if (categoryFilter !== "Mixed" && q.category !== categoryFilter) {
        return false;
      }
      if (topicQuery.trim()) {
        const hay = `${q.topic} ${q.prompt} ${q.conceptTags.join(" ")}`.toLowerCase();
        if (!hay.includes(topicQuery.trim().toLowerCase())) return false;
      }
      return true;
    });
  }, [
    questions,
    subjectFilter,
    mode,
    activeChapter,
    bookmarkedOnly,
    difficultyFilter,
    categoryFilter,
    topicQuery,
  ]);

  const handleLaunchSession = async (useAi: boolean) => {
    if (isGenerating) return;
    setIsGenerating(true);
    setSubmissionOutcome(null);
    setAnswers({});
    setSessionNotice(null);

    try {
      const targetSubject = getSubjectById(
        subjectFilter === "all" ? activeChapter?.subjectId ?? "physics" : subjectFilter,
        subjects
      );
      const targetCh = activeChapter;

      let chosenQuestions: QuestionRecord[] = [];
      let notice = "";

      if (mode === "level_assessment" || mode === "mixed_practice") {
        // Multi-chapter / multi-subject pool from existing stored/local questions
        chosenQuestions = selectOfflineQuestions({
          storedQuestions: questions,
          subjectId: mode === "level_assessment" ? "all" : subjectFilter,
          difficulty: mode === "level_assessment" ? "Mixed" : difficultyFilter,
          category: categoryFilter,
          topicQuery,
          count: mode === "level_assessment" ? 6 : questionCount,
        });
        notice =
          mode === "level_assessment"
            ? `Loaded ${chosenQuestions.length} multi-subject Level ${targetLevel} Assessment questions from your verified & local question bank.`
            : `Loaded ${chosenQuestions.length} mixed practice questions.`;

        if (useAi && targetCh) {
          const aiExtra = await generatePracticeQuestions({
            subject: targetSubject,
            chapter: targetCh,
            topic: topicQuery,
            difficulty: difficultyFilter,
            category: categoryFilter,
            count: Math.min(4, questionCount),
            storedQuestions: questions,
          });
          if (aiExtra.source === "ai_generated") {
            await saveQuestionsToBank(aiExtra.questions);
            chosenQuestions = [
              ...aiExtra.questions,
              ...chosenQuestions.slice(0, Math.max(0, 6 - aiExtra.questions.length)),
            ];
            notice = aiExtra.notice;
          } else if (useAi) {
            notice = `${aiExtra.notice} Multi-subject bank items loaded below.`;
          }
        }
      } else if (useAi && targetCh) {
        const outcome = await generatePracticeQuestions({
          subject: targetSubject,
          chapter: targetCh,
          topic: topicQuery,
          difficulty: difficultyFilter,
          category: categoryFilter,
          count: questionCount,
          storedQuestions: questions,
        });
        if (outcome.source === "ai_generated") {
          await saveQuestionsToBank(outcome.questions);
        }
        chosenQuestions = outcome.questions;
        notice = outcome.notice;
      } else {
        chosenQuestions = selectOfflineQuestions({
          storedQuestions: bookmarkedOnly
            ? questions.filter((q) => q.bookmarked)
            : questions,
          subjectId: subjectFilter,
          chapterId:
            mode === "chapter_practice" || mode === "topic_practice"
              ? targetCh?.id
              : undefined,
          difficulty: difficultyFilter,
          category: categoryFilter,
          topicQuery,
          count: questionCount,
        });
        notice = `Loaded ${chosenQuestions.length} offline/saved practice question${chosenQuestions.length === 1 ? "" : "s"}.`;
      }

      if (chosenQuestions.length === 0) {
        setSessionNotice(
          "No questions matched your active filter. Reset topic/difficulty filters or create a question manually."
        );
        return;
      }

      setActiveQuestions(chosenQuestions);
      setSessionNotice(notice);
      setStartedAtMs(Date.now());
      setSecondsLeft(
        mode === "timed_practice" || mode === "level_assessment"
          ? Math.max(5, timedMinutes) * 60
          : null
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmitPractice = async () => {
    if (activeQuestions.length === 0 || isSubmitting) return;
    setIsSubmitting(true);

    try {
      const targetCh = activeChapter;
      const lvlRule = snapshot.policy.levels.find((l) => l.level === targetLevel);
      const passPercent =
        mode === "level_assessment"
          ? lvlRule?.levelAssessmentPassPercent ?? 65
          : 60;

      const assessment = buildAssessmentRecord({
        title:
          mode === "level_assessment"
            ? `Level ${targetLevel} (${lvlRule?.title ?? ""}) Assessment`
            : mode === "timed_practice"
              ? `Timed Drill · ${targetCh?.title ?? "Mixed"}`
              : `${targetCh?.title ?? "Subject"} Practice`,
        mode,
        subjectId: mode === "level_assessment" ? "all" : subjectFilter,
        chapterId:
          mode === "chapter_practice" || mode === "topic_practice"
            ? targetCh?.id
            : undefined,
        targetLevel: mode === "level_assessment" ? targetLevel : undefined,
        questions: activeQuestions,
        timeLimitMinutes:
          mode === "timed_practice" || mode === "level_assessment"
            ? timedMinutes
            : undefined,
        passPercent,
      });

      const elapsed = startedAtMs
        ? Math.max(8, Math.round((Date.now() - startedAtMs) / 1000))
        : 60;
      const graded = await gradeAssessmentSubmission({
        assessment,
        questions: activeQuestions,
        answers,
        durationSeconds: elapsed,
      });

      const saved = await saveAssessmentOutcome({
        assessment,
        attempts: graded.attempts,
        result: graded.result,
        mistakes: graded.mistakes,
      });

      setSubmissionOutcome({
        result: graded.result,
        attempts: graded.attempts,
        mistakes: graded.mistakes,
        xpAwarded: saved.xpAwarded,
      });
      setSecondsLeft(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveManualQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChapter) {
      setMError("Please select a chapter first.");
      return;
    }
    if (!mPrompt.trim() || !mAnswerText.trim()) {
      setMError("Question prompt and correct/model answer are required.");
      return;
    }
    const isObj = mCategory === "MCQ" || mCategory === "Assertion and Reason";
    const opts = isObj
      ? [mOpt0, mOpt1, mOpt2, mOpt3].map((o) => o.trim()).filter(Boolean)
      : undefined;
    if (isObj && (!opts || opts.length < 2)) {
      setMError("Objective questions require at least 2 options.");
      return;
    }

    await createManualQuestion({
      subjectId: activeChapter.subjectId,
      chapterId: activeChapter.id,
      chapterTitle: activeChapter.title,
      topic: mTopic.trim() || activeChapter.title,
      category: mCategory,
      difficulty: mDifficulty,
      marks: mMarks,
      prompt: mPrompt,
      options: opts,
      correctOptionIndex: isObj ? Math.min(mCorrectIdx, (opts?.length ?? 1) - 1) : undefined,
      correctAnswerText: mAnswerText,
      markingScheme: [mExplanation.trim() || mAnswerText.trim()],
      explanation: mExplanation.trim() || mAnswerText.trim(),
      sourceType: mSourceType,
      pyqYearLabel: mSourceType === "verified_pyq" ? mPyqYear : undefined,
    });

    setShowAddQuestion(false);
    setMPrompt("");
    setMAnswerText("");
    setMExplanation("");
    setMTopic("");
    setMError(null);
    setSessionNotice("Saved question to your local Question Bank.");
  };

  const filteredMistakes = useMemo(() => {
    return mistakes
      .filter((m) => {
        if (mistakeStatusFilter === "open" && m.corrected) return false;
        if (mistakeStatusFilter === "corrected" && !m.corrected) return false;
        if (mistakeCatFilter !== "all" && m.category !== mistakeCatFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [mistakes, mistakeCatFilter, mistakeStatusFilter]);

  const formatTimer = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-6">
      {/* Header + Sub-Navigation */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Question Forge & Mistake Notebook
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Practise CBSE Class 12 questions, earn real evidence-backed chapter mastery, and track weak concepts
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: "forge", label: "Practice Forge" },
                {
                  id: "mistakes",
                  label: `Mistake Notebook (${mistakes.filter((m) => !m.corrected).length})`,
                },
                { id: "history", label: `History (${assessmentResults.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subTab === t.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {subTab === "forge" ? (
        <div className="space-y-6">
          {/* Generator / Mode Configuration Panel */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-5">
            {/* 6 Practice Modes */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {PRACTICE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`p-3 rounded-xl border text-left transition-colors ${
                    mode === m.id
                      ? "bg-sky-500/12 border-sky-500/50 text-slate-900 dark:text-slate-50"
                      : "bg-slate-50/80 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="text-xs font-semibold">{m.label}</div>
                  <div className="text-[11px] opacity-80 mt-0.5 line-clamp-2">
                    {m.desc}
                  </div>
                </button>
              ))}
            </div>

            {/* Filters Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject
                </label>
                <select
                  value={subjectFilter}
                  disabled={mode === "level_assessment"}
                  onChange={(e) => {
                    const val = e.target.value as SubjectId | "all";
                    setSubjectFilter(val);
                    if (val !== "all") {
                      const first = chapters.find((c) => c.subjectId === val);
                      setChapterId(first?.id ?? "");
                    }
                  }}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="all">All 6 Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {mode === "level_assessment" ? "Target Academic Level" : "Chapter"}
                </label>
                {mode === "level_assessment" ? (
                  <select
                    value={targetLevel}
                    onChange={(e) =>
                      setTargetLevel(Number(e.target.value) as AcademicLevelNumber)
                    }
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {snapshot.policy.levels
                      .filter((l) => l.level >= 2)
                      .map((l) => (
                        <option key={l.level} value={l.level}>
                          Level {l.level}: {l.title} (Pass {l.levelAssessmentPassPercent}%+)
                        </option>
                      ))}
                  </select>
                ) : (
                  <select
                    value={activeChapter?.id ?? ""}
                    onChange={(e) => setChapterId(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  >
                    {scopedChapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Category
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as QuestionCategory | "Mixed")
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="Mixed">Mixed Categories</option>
                  {ALL_QUESTION_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Difficulty
                </label>
                <select
                  value={difficultyFilter}
                  onChange={(e) =>
                    setDifficultyFilter(
                      e.target.value as QuestionDifficulty | "Mixed"
                    )
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  <option value="Mixed">Mixed Difficulty</option>
                  {ALL_QUESTION_DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Topic Focus (optional)
                </label>
                <input
                  type="text"
                  value={topicQuery}
                  onChange={(e) => setTopicQuery(e.target.value)}
                  placeholder="e.g., Gauss Law, Nernst Equation, Stack..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Count
                </label>
                <select
                  value={questionCount}
                  onChange={(e) => setQuestionCount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                >
                  {[2, 4, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} Qs
                    </option>
                  ))}
                </select>
              </div>

              {mode === "timed_practice" || mode === "level_assessment" ? (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Timer (min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={timedMinutes}
                    onChange={(e) =>
                      setTimedMinutes(
                        Math.max(5, Math.min(90, Number(e.target.value) || 15))
                      )
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                  />
                </div>
              ) : (
                <div className="sm:col-span-2 flex items-center pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={bookmarkedOnly}
                      onChange={(e) => setBookmarkedOnly(e.target.checked)}
                      className="accent-sky-600"
                    />
                    <span>Bookmarked</span>
                  </label>
                </div>
              )}

              <div className="sm:col-span-3 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddQuestion(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>Add Custom / PYQ</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Bank ready:{" "}
                <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                  {filteredBankQuestions.length} matching item
                  {filteredBankQuestions.length === 1 ? "" : "s"}
                </span>{" "}
                · AI items are labeled <span className="font-medium">AI-Generated</span>{" "}
                and never disguised as official CBSE PYQs.
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => handleLaunchSession(false)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Start Offline / Bank Set</span>
                </button>

                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => handleLaunchSession(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isGenerating ? "Preparing..." : "Generate AI Practice Set"}
                  </span>
                </button>
              </div>
            </div>

            {sessionNotice ? (
              <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-900 dark:text-sky-200">
                {sessionNotice}
              </div>
            ) : null}
          </section>

          {/* Active Practice / Assessment Session */}
          {activeQuestions.length > 0 ? (
            <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-slate-800/80">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                    Active Session ({activeQuestions.length} Question
                    {activeQuestions.length === 1 ? "" : "s"})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Objective items are graded deterministically; descriptive items use AI-assisted rubric analysis when online or keyword checkpoints offline.
                  </p>
                </div>

                {secondsLeft !== null ? (
                  <div
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono tabular-nums text-xs font-semibold border ${
                      secondsLeft <= 60
                        ? "bg-rose-500/10 border-rose-500/40 text-rose-600 dark:text-rose-400"
                        : "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200"
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatTimer(secondsLeft)}</span>
                  </div>
                ) : null}
              </div>

              {submissionOutcome ? (
                <div className="space-y-4">
                  <div
                    className={`p-4 rounded-xl border space-y-2 ${
                      submissionOutcome.result.passed
                        ? "bg-sky-500/10 border-sky-500/40"
                        : "bg-amber-500/10 border-amber-500/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                        Score: {submissionOutcome.result.marksAwarded} /{" "}
                        {submissionOutcome.result.maxMarks} marks (
                        {submissionOutcome.result.scorePercent}%) ·{" "}
                        {submissionOutcome.result.correctCount}/
                        {submissionOutcome.result.totalQuestions} correct
                      </div>
                      <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
                        +{submissionOutcome.xpAwarded} XP recorded
                      </span>
                    </div>
                    {submissionOutcome.result.weakTopics.length > 0 ? (
                      <p className="text-xs text-rose-700 dark:text-rose-300">
                        Weak concepts flagged into Mistake Notebook:{" "}
                        {submissionOutcome.result.weakTopics.join(", ")}.
                      </p>
                    ) : (
                      <p className="text-xs text-sky-800 dark:text-sky-200">
                        Strong accuracy recorded directly into chapter mastery evidence.
                      </p>
                    )}
                  </div>

                  {/* Detailed Per-Question Breakdown */}
                  <div className="space-y-4">
                    {activeQuestions.map((q, idx) => {
                      const attempt = submissionOutcome.attempts.find(
                        (a) => a.questionId === q.id
                      );
                      if (!attempt) return null;
                      const ev = attempt.evaluation;
                      return (
                        <div
                          key={q.id}
                          className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              Q{idx + 1} · {q.category} · {ev.marksAwarded}/
                              {ev.maxMarks} marks
                            </span>
                            <span
                              className={`font-medium ${
                                attempt.isCorrect
                                  ? "text-sky-600 dark:text-sky-400"
                                  : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {attempt.isCorrect ? "Correct" : "Needs Correction"} ·{" "}
                              {ev.confidenceLabel}
                            </span>
                          </div>
                          <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                            {q.prompt}
                          </p>
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">Your answer:</span>{" "}
                            {attempt.studentAnswer}
                          </div>
                          <div className="text-xs text-sky-800 dark:text-sky-200">
                            <span className="font-semibold">Model answer:</span>{" "}
                            {ev.modelAnswer}
                          </div>
                          {ev.expectedPoints.length > 0 ? (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-semibold">Expected value points:</span>{" "}
                              {ev.expectedPoints.join(" · ")}
                            </div>
                          ) : null}
                          {ev.missingConcepts.length > 0 ? (
                            <div className="text-xs text-rose-700 dark:text-rose-300">
                              <span className="font-semibold">Missing concepts:</span>{" "}
                              {ev.missingConcepts.join(", ")}
                            </div>
                          ) : null}
                          {ev.calculationErrors.length > 0 ? (
                            <div className="text-xs text-rose-700 dark:text-rose-300">
                              <span className="font-semibold">Calculation issues:</span>{" "}
                              {ev.calculationErrors.join(", ")}
                            </div>
                          ) : null}
                          {ev.incorrectReasoning.length > 0 ? (
                            <div className="text-xs text-amber-700 dark:text-amber-300">
                              <span className="font-semibold">Reasoning note:</span>{" "}
                              {ev.incorrectReasoning.join(" ")}
                            </div>
                          ) : null}
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">Suggested correction:</span>{" "}
                            {ev.suggestedCorrection}
                          </div>
                          {ev.disclaimer ? (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 pt-1">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-amber-500" />
                              <span>{ev.disclaimer}</span>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSubmissionOutcome(null);
                        setAnswers({});
                        setStartedAtMs(Date.now());
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Retry Same Set</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {activeQuestions.map((q, idx) => {
                    const draft = answers[q.id] ?? {};
                    const objective = isObjectiveQuestion(q);
                    const storedItem = questions.find((item) => item.id === q.id);
                    const isBookmarked = storedItem?.bookmarked ?? q.bookmarked;
                    return (
                      <div
                        key={q.id}
                        className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span>
                            Q{idx + 1} · {q.chapterTitle} · {q.topic} · {q.category} ·{" "}
                            {q.difficulty} · {q.marks}m
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-sky-700 dark:text-sky-400">
                              {sourceBadgeLabel(q.sourceType, q.pyqYearLabel)}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!storedItem) {
                                  await saveQuestionsToBank([
                                    { ...q, bookmarked: true },
                                  ]);
                                } else {
                                  await toggleQuestionBookmark(q.id);
                                }
                              }}
                              aria-label="Toggle bookmark"
                              className={`p-1 rounded border transition-colors ${
                                isBookmarked
                                  ? "border-amber-400/60 text-amber-500 bg-amber-500/10"
                                  : "border-slate-200 dark:border-slate-700 text-slate-400 hover:text-amber-500"
                              }`}
                            >
                              <Bookmark className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                          {q.prompt}
                        </p>

                        {objective && q.options ? (
                          <div className="space-y-2">
                            {q.options.map((opt, optIdx) => (
                              <label
                                key={optIdx}
                                className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                  draft.selectedOptionIndex === optIdx
                                    ? "bg-sky-500/12 border-sky-500/50 text-slate-900 dark:text-slate-50"
                                    : "border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`qf-${q.id}`}
                                  checked={draft.selectedOptionIndex === optIdx}
                                  onChange={() =>
                                    setAnswers((prev) => ({
                                      ...prev,
                                      [q.id]: {
                                        ...prev[q.id],
                                        selectedOptionIndex: optIdx,
                                      },
                                    }))
                                  }
                                  className="mt-0.5 accent-sky-600"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : (
                          <textarea
                            rows={4}
                            value={draft.studentAnswer ?? ""}
                            onChange={(e) =>
                              setAnswers((prev) => ({
                                ...prev,
                                [q.id]: {
                                  ...prev[q.id],
                                  studentAnswer: e.target.value,
                                },
                              }))
                            }
                            placeholder="Write steps, formulas, or code cleanly..."
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                          />
                        )}
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleSubmitPractice}
                      className="px-5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
                    >
                      {isSubmitting
                        ? "Evaluating & Updating Mastery..."
                        : "Submit & Evaluate"}
                    </button>
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </div>
      ) : null}

      {subTab === "mistakes" ? (
        <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Mistake Notebook
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every incorrect question is logged here so you can diagnose error types and fix conceptual gaps
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={mistakeStatusFilter}
                onChange={(e) =>
                  setMistakeStatusFilter(
                    e.target.value as "open" | "corrected" | "all"
                  )
                }
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="open">Open Mistakes</option>
                <option value="corrected">Corrected</option>
                <option value="all">All Mistakes</option>
              </select>

              <select
                value={mistakeCatFilter}
                onChange={(e) =>
                  setMistakeCatFilter(e.target.value as MistakeCategory | "all")
                }
                className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All Error Categories</option>
                {MISTAKE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredMistakes.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <Wrench className="w-5 h-5 mx-auto text-slate-400" />
              <p>No mistakes match this filter.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredMistakes.map((m) => {
                const subj = getSubjectById(m.subjectId, subjects);
                const theme = getSubjectVisualTheme(m.subjectId);
                return (
                  <div
                    key={m.id}
                    className={`p-4 rounded-xl border space-y-2.5 ${
                      m.corrected
                        ? "bg-slate-50/70 dark:bg-[#080D1B]/60 border-slate-200/70 dark:border-slate-800/70 opacity-85"
                        : "bg-rose-500/5 border-rose-300/60 dark:border-rose-800/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-semibold ${theme.textClass}`}>
                          {subj.shortName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {m.chapterTitle}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-amber-600 dark:text-amber-400">
                          {m.category}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSubTab("forge");
                            setSubjectFilter(m.subjectId);
                            setChapterId(m.chapterId);
                            setTopicQuery(m.topic);
                            setMode("topic_practice");
                          }}
                          className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Re-Practise Topic
                        </button>
                        <button
                          type="button"
                          onClick={() => markMistakeCorrected(m.id, !m.corrected)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                            m.corrected
                              ? "border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                              : "bg-sky-600 hover:bg-sky-500 text-white"
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {m.corrected ? "Reopen Mistake" : "Mark Corrected"}
                          </span>
                        </button>
                      </div>
                    </div>

                    <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                      {m.questionPrompt}
                    </p>
                    <div className="text-xs text-rose-700 dark:text-rose-300">
                      <span className="font-semibold">Recorded attempt:</span>{" "}
                      {m.studentAnswer}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">Correction & Explanation:</span>{" "}
                      {m.correctAnswerOrExplanation}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {subTab === "history" ? (
        <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Practice & Assessment History
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {attempts.length} total question attempts across{" "}
                {assessmentResults.length} completed session(s)
              </p>
            </div>
            <History className="w-4 h-4 text-violet-500" />
          </div>

          {assessmentResults.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No completed practice sets or assessments yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {[...assessmentResults]
                .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
                .slice(0, 20)
                .map((res) => (
                  <div
                    key={res.id}
                    className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                        {res.mode.replace("_", " ").toUpperCase()} ·{" "}
                        {res.subjectId === "all"
                          ? "Multi-Subject"
                          : getSubjectById(res.subjectId, subjects).name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {res.completedAt.slice(0, 10)} · {res.correctCount}/
                        {res.totalQuestions} correct · {res.marksAwarded}/
                        {res.maxMarks} marks
                      </div>
                    </div>
                    <span
                      className={`font-mono tabular-nums text-xs font-semibold ${
                        res.passed
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-rose-600 dark:text-rose-400"
                      }`}
                    >
                      {res.scorePercent}% ({res.passed ? "Passed" : "Needs Work"})
                    </span>
                  </div>
                ))}
            </div>
          )}
        </section>
      ) : null}

      {/* Manual / Verified PYQ Question Modal */}
      {showAddQuestion ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          onClick={() => setShowAddQuestion(false)}
        >
          <form
            onSubmit={handleSaveManualQuestion}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Add Manual Question or Verified PYQ
              </h3>
              <button
                type="button"
                onClick={() => setShowAddQuestion(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Source Provenance</label>
                <select
                  value={mSourceType}
                  onChange={(e) =>
                    setMSourceType(e.target.value as "manual_local" | "verified_pyq")
                  }
                  className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="manual_local">Manual Local Practice</option>
                  <option value="verified_pyq">User-Verified CBSE PYQ</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Category</label>
                <select
                  value={mCategory}
                  onChange={(e) => setMCategory(e.target.value as QuestionCategory)}
                  className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  {ALL_QUESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Difficulty</label>
                <select
                  value={mDifficulty}
                  onChange={(e) => setMDifficulty(e.target.value as QuestionDifficulty)}
                  className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  {ALL_QUESTION_DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium mb-1">Topic</label>
                <input
                  type="text"
                  value={mTopic}
                  onChange={(e) => setMTopic(e.target.value)}
                  placeholder="Sub-topic name"
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {mSourceType === "verified_pyq" ? "CBSE Paper Year" : "Marks"}
                </label>
                {mSourceType === "verified_pyq" ? (
                  <input
                    type="text"
                    value={mPyqYear}
                    onChange={(e) => setMPyqYear(e.target.value)}
                    placeholder="e.g., CBSE 2024 Set-1"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                ) : (
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={mMarks}
                    onChange={(e) => setMMarks(Number(e.target.value) || 1)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Question Prompt</label>
              <textarea
                rows={3}
                value={mPrompt}
                onChange={(e) => setMPrompt(e.target.value)}
                placeholder="Enter exact question statement..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            {(mCategory === "MCQ" || mCategory === "Assertion and Reason") ? (
              <div className="space-y-2">
                <label className="block text-xs font-medium">
                  Options (Select correct option radio)
                </label>
                {[
                  { val: mOpt0, set: setMOpt0, idx: 0 },
                  { val: mOpt1, set: setMOpt1, idx: 1 },
                  { val: mOpt2, set: setMOpt2, idx: 2 },
                  { val: mOpt3, set: setMOpt3, idx: 3 },
                ].map((opt) => (
                  <div key={opt.idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="manual-opt"
                      checked={mCorrectIdx === opt.idx}
                      onChange={() => setMCorrectIdx(opt.idx)}
                      className="accent-sky-600"
                    />
                    <input
                      type="text"
                      value={opt.val}
                      onChange={(e) => opt.set(e.target.value)}
                      placeholder={`Option ${opt.idx + 1}`}
                      className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                    />
                  </div>
                ))}
              </div>
            ) : null}

            <div>
              <label className="block text-xs font-medium mb-1">
                Model / Correct Answer
              </label>
              <textarea
                rows={2}
                value={mAnswerText}
                onChange={(e) => setMAnswerText(e.target.value)}
                placeholder="Correct option text or step-by-step marking scheme answer..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Explanation (optional)
              </label>
              <input
                type="text"
                value={mExplanation}
                onChange={(e) => setMExplanation(e.target.value)}
                placeholder="Brief reasoning or textbook formula"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            {mError ? (
              <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{mError}</span>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddQuestion(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                Save to Bank
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
