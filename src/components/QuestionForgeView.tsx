import React, { useEffect, useMemo, useRef, useState } from "react";
import { Clock } from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import { saveAssessmentOutcome, saveQuestionsToBank } from "../db/studyArcDb";
import { useQuestionBank } from "../hooks/useScopedQueries";
import {
  type DraftAnswerMap,
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../questions/assessmentEngine";
import { generatePracticeQuestions } from "../questions/questionGenerator";
import {
  filterQuestionsForForge,
  selectOfflineQuestions,
} from "../questions/questionRepository";
import type {
  AcademicLevelNumber,
  AssessmentMode,
  AssessmentResultRecord,
  ChapterRecord,
  MistakeRecord,
  QuestionAttemptRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectId,
  SubjectRecord,
} from "../types";
import { AnswerSubmissionPanel } from "./question-forge/AnswerSubmissionPanel";
import { ManualQuestionModal } from "./question-forge/ManualQuestionModal";
import { MistakeNotebook } from "./question-forge/MistakeNotebook";
import {
  QuestionFeedback,
  type SubmissionOutcomeState,
} from "./question-forge/QuestionFeedback";
import { QuestionGeneratorForm } from "./question-forge/QuestionGeneratorForm";
import { QuestionHistory } from "./question-forge/QuestionHistory";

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
  attempts: QuestionAttemptRecord[];
  assessmentResults: AssessmentResultRecord[];
  mistakes: MistakeRecord[];
  launchContext: QuestionForgeLaunchContext | null;
}

export const QuestionForgeView: React.FC<QuestionForgeViewProps> = ({
  snapshot,
  subjects,
  chapters,
  attempts,
  assessmentResults,
  mistakes,
  launchContext,
}) => {
  const questions = useQuestionBank();
  const [subTab, setSubTab] = useState<"forge" | "mistakes" | "history">(
    "forge"
  );

  // Filter / Setup Controls
  const [mode, setMode] = useState<AssessmentMode>("chapter_practice");
  const [subjectFilter, setSubjectFilter] = useState<SubjectId | "all">(
    "physics"
  );
  const [chapterId, setChapterId] = useState<string>("");
  const [topicQuery, setTopicQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<
    QuestionCategory | "Mixed"
  >("Mixed");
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
  const [submissionOutcome, setSubmissionOutcome] =
    useState<SubmissionOutcomeState | null>(null);
  const [showAddQuestion, setShowAddQuestion] = useState(false);

  // Genuine per-question timing & retake lineage refs (zero typing re-renders)
  const perQuestionSecondsRef = useRef<Record<string, number>>({});
  const activeTimerRef = useRef<{ questionId: string; enteredAtMs: number } | null>(
    null
  );
  const [sessionLineage, setSessionLineage] = useState<{
    originalAssessmentId: string | null;
    attemptNumber: number;
  }>({ originalAssessmentId: null, attemptNumber: 1 });

  const resetQuestionTiming = (firstQuestionId?: string) => {
    perQuestionSecondsRef.current = {};
    activeTimerRef.current = firstQuestionId
      ? { questionId: firstQuestionId, enteredAtMs: Date.now() }
      : null;
  };

  const flushActiveQuestionTime = (nextQuestionId?: string) => {
    const now = Date.now();
    const current = activeTimerRef.current;
    if (current) {
      const elapsedSec = Math.max(0, (now - current.enteredAtMs) / 1000);
      perQuestionSecondsRef.current[current.questionId] =
        (perQuestionSecondsRef.current[current.questionId] ?? 0) + elapsedSec;
    }
    if (nextQuestionId) {
      activeTimerRef.current = { questionId: nextQuestionId, enteredAtMs: now };
    } else {
      activeTimerRef.current = null;
    }
  };

  const handleQuestionInteract = (questionId: string) => {
    if (activeTimerRef.current?.questionId === questionId) return;
    flushActiveQuestionTime(questionId);
  };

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
    return filterQuestionsForForge({
      questions,
      subjectId: subjectFilter,
      chapterId:
        (mode === "chapter_practice" || mode === "topic_practice") && activeChapter
          ? activeChapter.id
          : undefined,
      bookmarkedOnly,
      difficulty: difficultyFilter,
      category: categoryFilter,
      topicQuery,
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
        subjectFilter === "all"
          ? activeChapter?.subjectId ?? "physics"
          : subjectFilter,
        subjects
      );
      const targetCh = activeChapter;

      let chosenQuestions: QuestionRecord[] = [];
      let notice = "";

      if (mode === "level_assessment" || mode === "mixed_practice") {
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
              ...chosenQuestions.slice(
                0,
                Math.max(0, 6 - aiExtra.questions.length)
              ),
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
      resetQuestionTiming(chosenQuestions[0]?.id);
      setSessionLineage({ originalAssessmentId: null, attemptNumber: 1 });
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
      const lvlRule = snapshot.policy.levels.find(
        (l) => l.level === targetLevel
      );
      const passPercent =
        mode === "level_assessment"
          ? lvlRule?.levelAssessmentPassPercent ?? 65
          : 60;

      flushActiveQuestionTime();
      const measuredTimes: Record<string, number> = {};
      for (const q of activeQuestions) {
        if (typeof perQuestionSecondsRef.current[q.id] === "number") {
          measuredTimes[q.id] = Math.round(perQuestionSecondsRef.current[q.id]);
        }
      }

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
        attemptNumber: sessionLineage.attemptNumber,
        retakeOfAssessmentId: sessionLineage.originalAssessmentId ?? undefined,
      });

      const elapsed = startedAtMs
        ? Math.max(8, Math.round((Date.now() - startedAtMs) / 1000))
        : 60;
      const graded = await gradeAssessmentSubmission({
        assessment,
        questions: activeQuestions,
        answers,
        durationSeconds: elapsed,
        perQuestionTimes:
          Object.keys(measuredTimes).length > 0 ? measuredTimes : undefined,
      });

      const saved = await saveAssessmentOutcome({
        assessment,
        attempts: graded.attempts,
        result: graded.result,
        mistakes: graded.mistakes,
      });

      if (!sessionLineage.originalAssessmentId) {
        setSessionLineage({
          originalAssessmentId: assessment.id,
          attemptNumber: 1,
        });
      }

      setSubmissionOutcome({
        result: {
          ...graded.result,
          xpEligible: saved.xpEligible,
          retakeOfAssessmentId: assessment.retakeOfAssessmentId,
          attemptNumber: assessment.attemptNumber,
        },
        attempts: graded.attempts,
        mistakes: graded.mistakes,
        xpAwarded: saved.xpAwarded,
      });
      setSecondsLeft(null);
    } finally {
      setIsSubmitting(false);
    }
  };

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
              Practise CBSE Class 12 questions, earn real evidence-backed
              chapter mastery, and track weak concepts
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
                {
                  id: "history",
                  label: `History (${assessmentResults.length})`,
                },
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
          <QuestionGeneratorForm
            snapshot={snapshot}
            subjects={subjects}
            chapters={chapters}
            scopedChapters={scopedChapters}
            activeChapter={activeChapter}
            mode={mode}
            subjectFilter={subjectFilter}
            categoryFilter={categoryFilter}
            difficultyFilter={difficultyFilter}
            topicQuery={topicQuery}
            questionCount={questionCount}
            timedMinutes={timedMinutes}
            targetLevel={targetLevel}
            bookmarkedOnly={bookmarkedOnly}
            filteredBankCount={filteredBankQuestions.length}
            isGenerating={isGenerating}
            sessionNotice={sessionNotice}
            onModeChange={setMode}
            onSubjectChange={(val, firstChapterId) => {
              setSubjectFilter(val);
              if (val !== "all") setChapterId(firstChapterId);
            }}
            onChapterChange={setChapterId}
            onCategoryChange={setCategoryFilter}
            onDifficultyChange={setDifficultyFilter}
            onTopicChange={setTopicQuery}
            onCountChange={setQuestionCount}
            onTimedMinutesChange={setTimedMinutes}
            onTargetLevelChange={setTargetLevel}
            onBookmarkedOnlyChange={setBookmarkedOnly}
            onOpenAddQuestion={() => setShowAddQuestion(true)}
            onLaunchSession={handleLaunchSession}
          />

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
                    Objective items are graded deterministically; descriptive
                    items use AI-assisted rubric analysis when online or keyword
                    checkpoints offline.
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
                <QuestionFeedback
                  activeQuestions={activeQuestions}
                  submissionOutcome={submissionOutcome}
                  onRetry={() => {
                    const originalId =
                      sessionLineage.originalAssessmentId ??
                      submissionOutcome.result.assessmentId;
                    setSessionLineage({
                      originalAssessmentId: originalId,
                      attemptNumber: sessionLineage.attemptNumber + 1,
                    });
                    setSubmissionOutcome(null);
                    setAnswers({});
                    setStartedAtMs(Date.now());
                    resetQuestionTiming(activeQuestions[0]?.id);
                    setSecondsLeft(
                      mode === "timed_practice" || mode === "level_assessment"
                        ? Math.max(5, timedMinutes) * 60
                        : null
                    );
                  }}
                />
              ) : (
                <AnswerSubmissionPanel
                  activeQuestions={activeQuestions}
                  storedQuestions={questions}
                  answers={answers}
                  isSubmitting={isSubmitting}
                  onChangeAnswers={setAnswers}
                  onQuestionInteract={handleQuestionInteract}
                  onSubmit={handleSubmitPractice}
                />
              )}
            </section>
          ) : null}
        </div>
      ) : null}

      {subTab === "mistakes" ? (
        <MistakeNotebook
          mistakes={mistakes}
          subjects={subjects}
          onRePracticeTopic={(m) => {
            setSubTab("forge");
            setSubjectFilter(m.subjectId);
            setChapterId(m.chapterId);
            setTopicQuery(m.topic);
            setMode("topic_practice");
          }}
        />
      ) : null}

      {subTab === "history" ? (
        <QuestionHistory
          attempts={attempts}
          assessmentResults={assessmentResults}
          subjects={subjects}
        />
      ) : null}

      {showAddQuestion ? (
        <ManualQuestionModal
          activeChapter={activeChapter}
          onClose={() => setShowAddQuestion(false)}
          onSaved={setSessionNotice}
        />
      ) : null}
    </div>
  );
};
