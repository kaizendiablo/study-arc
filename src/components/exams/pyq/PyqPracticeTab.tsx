import React, { useMemo, useRef, useState } from "react";
import { Play, RotateCcw, ShieldAlert } from "lucide-react";
import { saveAssessmentOutcome } from "../../../db/studyArcDb";
import {
  buildPyqPracticeSelection,
  classifyQuestionProvenance,
  extractPyqFilterOptions,
  filterPyqPapers,
  hasReliableExplanation,
} from "../../../pyq/pyqRepository";
import {
  type DraftAnswerMap,
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../../../questions/assessmentEngine";
import { isObjectiveQuestion } from "../../../questions/questionEvaluator";
import type {
  AssessmentResultRecord,
  ChapterRecord,
  MistakeRecord,
  PyqPaperRecord,
  QuestionAttemptRecord,
  QuestionRecord,
  SubjectId,
  SubjectRecord,
} from "../../../types";
import { QuestionProvenanceBadge } from "./PyqBadges";

interface PyqPracticeTabProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  papers: PyqPaperRecord[];
  questions: QuestionRecord[];
  assessmentResults: AssessmentResultRecord[];
}

export const PyqPracticeTab: React.FC<PyqPracticeTabProps> = ({
  subjects,
  chapters,
  papers,
  questions,
  assessmentResults,
}) => {
  const [subjectId, setSubjectId] = useState<SubjectId | "all">("all");
  const [chapterId, setChapterId] = useState<string>("all");
  const [year, setYear] = useState<number | "all">("all");
  const [paperId, setPaperId] = useState<string>("all");
  const [count, setCount] = useState<number>(5);

  const [activeQuestions, setActiveQuestions] = useState<QuestionRecord[]>([]);
  const [answers, setAnswers] = useState<DraftAnswerMap>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [lineage, setLineage] = useState<{
    originalAssessmentId: string | null;
    attemptNumber: number;
  }>({ originalAssessmentId: null, attemptNumber: 1 });
  const [outcome, setOutcome] = useState<{
    result: AssessmentResultRecord;
    attempts: QuestionAttemptRecord[];
    mistakes: MistakeRecord[];
    xpAwarded: number;
  } | null>(null);

  const perQuestionSecondsRef = useRef<Record<string, number>>({});
  const activeTimerRef = useRef<{ questionId: string; enteredAtMs: number } | null>(
    null
  );

  const scopedChapters = useMemo(() => {
    if (subjectId === "all") return chapters;
    return chapters.filter((c) => c.subjectId === subjectId);
  }, [chapters, subjectId]);

  const filterOptions = useMemo(
    () => extractPyqFilterOptions(questions, papers),
    [questions, papers]
  );

  const availablePyqs = useMemo(
    () =>
      buildPyqPracticeSelection(
        questions,
        papers,
        { subjectId, chapterId, year, paperId },
        50
      ),
    [questions, papers, subjectId, chapterId, year, paperId]
  );

  const matchingBoardPapers = useMemo(
    () =>
      filterPyqPapers(papers, {
        subjectId,
        year,
        collectionFilter: "board_all",
      }),
    [papers, subjectId, year]
  );

  const officialCount = availablePyqs.filter(
    (q) => classifyQuestionProvenance(q) === "official_verified_pyq"
  ).length;
  const userEnteredCount = availablePyqs.length - officialCount;

  const recentPyqResults = useMemo(
    () =>
      assessmentResults
        .filter((r) => r.mode === "pyq_paper")
        .slice(0, 6),
    [assessmentResults]
  );

  const resetTiming = (firstId?: string) => {
    perQuestionSecondsRef.current = {};
    activeTimerRef.current = firstId
      ? { questionId: firstId, enteredAtMs: Date.now() }
      : null;
  };

  const flushTiming = (nextId?: string) => {
    const now = Date.now();
    const cur = activeTimerRef.current;
    if (cur) {
      perQuestionSecondsRef.current[cur.questionId] =
        (perQuestionSecondsRef.current[cur.questionId] ?? 0) +
        Math.max(0, (now - cur.enteredAtMs) / 1000);
    }
    activeTimerRef.current = nextId ? { questionId: nextId, enteredAtMs: now } : null;
  };

  const handleInteract = (qId: string) => {
    if (activeTimerRef.current?.questionId === qId) return;
    flushTiming(qId);
  };

  const handleStart = () => {
    const chosen = buildPyqPracticeSelection(
      questions,
      papers,
      { subjectId, chapterId, year, paperId },
      count
    );
    if (chosen.length === 0) {
      setNotice("No PYQ questions match this selection. Add PYQs or broaden filters.");
      return;
    }
    setActiveQuestions(chosen);
    setAnswers({});
    setOutcome(null);
    setNotice(null);
    setStartedAtMs(Date.now());
    setLineage({ originalAssessmentId: null, attemptNumber: 1 });
    resetTiming(chosen[0]?.id);
  };

  const handleSubmit = async () => {
    if (activeQuestions.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      flushTiming();
      const measuredTimes: Record<string, number> = {};
      for (const q of activeQuestions) {
        if (typeof perQuestionSecondsRef.current[q.id] === "number") {
          measuredTimes[q.id] = Math.round(perQuestionSecondsRef.current[q.id]);
        }
      }
      const linkedPaper = paperId !== "all" ? papers.find((p) => p.id === paperId) : undefined;
      const assessment = buildAssessmentRecord({
        title: linkedPaper
          ? `PYQ Practice · ${linkedPaper.title}`
          : year !== "all"
            ? `PYQ Practice · ${year}`
            : "PYQ Practice Set",
        mode: "pyq_paper",
        subjectId,
        chapterId: chapterId !== "all" ? chapterId : undefined,
        questions: activeQuestions,
        passPercent: 60,
        attemptNumber: lineage.attemptNumber,
        retakeOfAssessmentId: lineage.originalAssessmentId ?? undefined,
      });
      const elapsed = startedAtMs
        ? Math.max(1, Math.round((Date.now() - startedAtMs) / 1000))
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
      if (!lineage.originalAssessmentId) {
        setLineage({ originalAssessmentId: assessment.id, attemptNumber: 1 });
      }
      setOutcome({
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
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
            PYQ Practice Mode
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Practises PYQ entries only (AI-generated and manual practice items
            are excluded). Uses the existing assessment engine and saves
            independent history without awarding duplicate XP.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            aria-label="Practice subject"
            value={subjectId}
            onChange={(e) => {
              setSubjectId(e.target.value as SubjectId | "all");
              setChapterId("all");
            }}
            className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Practice chapter"
            value={chapterId}
            onChange={(e) => setChapterId(e.target.value)}
            className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Chapters</option>
            {scopedChapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            aria-label="Practice year"
            value={year === "all" ? "all" : String(year)}
            onChange={(e) =>
              setYear(e.target.value === "all" ? "all" : Number(e.target.value))
            }
            className="px-2.5 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Years</option>
            {filterOptions.years.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>

          <select
            aria-label="Practice paper"
            value={paperId}
            onChange={(e) => setPaperId(e.target.value)}
            className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">Any Board PYQ Paper ({matchingBoardPapers.length})</option>
            {matchingBoardPapers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.year} {p.examType === "compartment" ? "Comptt" : "Main"} — {p.title}
              </option>
            ))}
          </select>

          <input
            aria-label="Practice question count"
            type="number"
            min={1}
            max={50}
            value={count}
            onChange={(e) =>
              setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
            }
            className="px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">
            Matching Board PYQ Questions:{" "}
            <strong className="font-mono">{availablePyqs.length}</strong>{" "}
            ({officialCount} official verified · {userEnteredCount} user-entered unverified)
            {availablePyqs.length === 0 && matchingBoardPapers.length > 0
              ? ` · ${matchingBoardPapers.length} downloadable archive(s) exist in Paper Library`
              : ""}
          </span>
          <button
            type="button"
            onClick={handleStart}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Start PYQ Practice</span>
          </button>
        </div>

        {notice ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">{notice}</p>
        ) : null}
      </section>

      {activeQuestions.length > 0 ? (
        <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
          {outcome ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-sky-500/40 bg-sky-500/10 flex flex-wrap items-center justify-between gap-2">
                <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                  Score: {outcome.result.marksAwarded} / {outcome.result.maxMarks} marks ({outcome.result.scorePercent}%)
                </div>
                <span className="font-mono text-xs text-amber-600 dark:text-amber-400">
                  {outcome.xpAwarded === 0
                    ? outcome.result.retakeOfAssessmentId
                      ? "0 XP (retake recorded independently)"
                      : "0 XP (PYQ practice decoupled from XP)"
                    : `+${outcome.xpAwarded} XP`}
                </span>
              </div>

              {activeQuestions.map((q, idx) => {
                const attempt = outcome.attempts.find((a) => a.questionId === q.id);
                if (!attempt) return null;
                const reliable = hasReliableExplanation(q);
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        Q{idx + 1} · {q.marks} {q.marks === 1 ? "mark" : "marks"} ·{" "}
                        {attempt.evaluation.marksAwarded}/{attempt.evaluation.maxMarks} awarded
                      </span>
                      <QuestionProvenanceBadge question={q} />
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                      {q.prompt}
                    </p>
                    <div>
                      <span className="font-semibold">Your answer:</span> {attempt.studentAnswer}
                    </div>
                    <div>
                      <span className="font-semibold">Answer reference:</span>{" "}
                      {q.correctAnswerText}
                    </div>
                    {reliable ? (
                      <div className="space-y-1 text-slate-600 dark:text-slate-300">
                        {q.markingScheme.filter((s) => s.trim()).length > 0 ? (
                          <div>
                            <span className="font-semibold">Marking guidance:</span>{" "}
                            {q.markingScheme.filter((s) => s.trim()).join(" · ")}
                          </div>
                        ) : null}
                        {q.explanation.trim() ? (
                          <div>
                            <span className="font-semibold">Explanation:</span>{" "}
                            {q.explanation}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 italic">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          No reliable marking scheme or explanation is recorded
                          for this entry.
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const orig =
                      lineage.originalAssessmentId ?? outcome.result.assessmentId;
                    setLineage({
                      originalAssessmentId: orig,
                      attemptNumber: lineage.attemptNumber + 1,
                    });
                    setOutcome(null);
                    setAnswers({});
                    setStartedAtMs(Date.now());
                    resetTiming(activeQuestions[0]?.id);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retake Set (Independent Record)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {activeQuestions.map((q, idx) => {
                const draft = answers[q.id] ?? {};
                const objective = isObjectiveQuestion(q);
                return (
                  <div
                    key={q.id}
                    onPointerDown={() => handleInteract(q.id)}
                    onFocus={() => handleInteract(q.id)}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        Q{idx + 1} · {q.chapterTitle} · {q.category} · {q.marks}m
                      </span>
                      <QuestionProvenanceBadge question={q} />
                    </div>
                    <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                      {q.prompt}
                    </p>
                    {objective && q.options ? (
                      <div className="space-y-1.5">
                        {q.options.map((opt, optIdx) => (
                          <label
                            key={optIdx}
                            className={`flex items-start gap-2 p-2 rounded-lg border text-xs cursor-pointer ${
                              draft.selectedOptionIndex === optIdx
                                ? "bg-sky-500/12 border-sky-500/50"
                                : "border-slate-200 dark:border-slate-800"
                            }`}
                          >
                            <input
                              type="radio"
                              name={`pyq-p-${q.id}`}
                              checked={draft.selectedOptionIndex === optIdx}
                              onChange={() => {
                                handleInteract(q.id);
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: {
                                    ...prev[q.id],
                                    selectedOptionIndex: optIdx,
                                  },
                                }));
                              }}
                              className="mt-0.5 accent-sky-600"
                            />
                            <span>{opt}</span>
                          </label>
                        ))}
                      </div>
                    ) : (
                      <textarea
                        rows={3}
                        value={draft.studentAnswer ?? ""}
                        onChange={(e) => {
                          handleInteract(q.id);
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: {
                              ...prev[q.id],
                              studentAnswer: e.target.value,
                            },
                          }));
                        }}
                        placeholder="Write your answer..."
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                      />
                    )}
                  </div>
                );
              })}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleSubmit}
                  className="px-5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
                >
                  {isSubmitting ? "Evaluating..." : "Submit PYQ Practice"}
                </button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {recentPyqResults.length > 0 ? (
        <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-3">
          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
            Recent PYQ Practice Results
          </h4>
          <div className="space-y-2">
            {recentPyqResults.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 text-xs"
              >
                <div className="font-mono text-slate-700 dark:text-slate-200">
                  {r.marksAwarded}/{r.maxMarks} marks ({r.scorePercent}%) ·{" "}
                  {r.correctCount}/{r.totalQuestions} correct
                  {r.attemptNumber && r.attemptNumber > 1
                    ? ` · Attempt #${r.attemptNumber}`
                    : ""}
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {new Date(r.completedAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
};
