import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Lock,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ChapterPrerequisiteEvaluation } from "../academic/prerequisiteEngine";
import { getSubjectById } from "../data/curriculum";
import {
  recordPrerequisiteUnlock,
  saveAssessmentOutcome,
  saveQuestionsToBank,
} from "../db/studyArcDb";
import {
  type DraftAnswerMap,
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../questions/assessmentEngine";
import { isObjectiveQuestion } from "../questions/questionEvaluator";
import { generatePracticeQuestions } from "../questions/questionGenerator";
import type {
  AssessmentResultRecord,
  ChapterRecord,
  PrerequisiteUnlockRecord,
  QuestionRecord,
  SubjectRecord,
} from "../types";

interface PrerequisiteAssessmentProps {
  chapter: ChapterRecord;
  prereqEval: ChapterPrerequisiteEvaluation;
  subjects: SubjectRecord[];
  storedQuestions: QuestionRecord[];
  unlocks: PrerequisiteUnlockRecord[];
  onClose: () => void;
  onUnlocked?: () => void;
}

export const PrerequisiteAssessment: React.FC<PrerequisiteAssessmentProps> = ({
  chapter,
  prereqEval,
  subjects,
  storedQuestions,
  unlocks,
  onClose,
  onUnlocked,
}) => {
  const [activePrereqIdx, setActivePrereqIdx] = useState(0);
  const [phase, setPhase] = useState<
    "overview" | "loading" | "testing" | "result"
  >("overview");
  const [questions, setQuestions] = useState<QuestionRecord[]>([]);
  const [answers, setAnswers] = useState<DraftAnswerMap>({});
  const [generationNotice, setGenerationNotice] = useState<string | null>(null);
  const [startedAtMs, setStartedAtMs] = useState<number>(Date.now());
  const [lastResult, setLastResult] = useState<AssessmentResultRecord | null>(
    null
  );
  const [xpAwarded, setXpAwarded] = useState(0);
  const [overrideWarningChecked, setOverrideWarningChecked] = useState(false);
  const [overrideNotice, setOverrideNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const subject = getSubjectById(chapter.subjectId, subjects);
  const missingItem =
    prereqEval.missingRequirements[activePrereqIdx] ??
    prereqEval.missingRequirements[0];

  const chapterUnlocks = useMemo(
    () =>
      unlocks
        .filter((u) => u.chapterId === chapter.id)
        .sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt)),
    [unlocks, chapter.id]
  );

  const handleStartDiagnostic = async () => {
    const prereqChapter = missingItem?.prerequisiteChapter;
    if (!missingItem || !prereqChapter) return;
    setPhase("loading");
    setLastResult(null);
    setAnswers({});

    const outcome = await generatePracticeQuestions({
      subject,
      chapter: prereqChapter,
      topic: missingItem.dependency.requiredConcept,
      difficulty: "Medium",
      category: "MCQ",
      count: 4,
      storedQuestions,
    });

    if (outcome.source === "ai_generated") {
      await saveQuestionsToBank(outcome.questions);
    }

    setQuestions(outcome.questions);
    setGenerationNotice(outcome.notice);
    setStartedAtMs(Date.now());
    setPhase("testing");
  };

  const handleSubmitDiagnostic = async () => {
    const prereqChapter = missingItem?.prerequisiteChapter;
    if (!missingItem || !prereqChapter || questions.length === 0 || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const assessment = buildAssessmentRecord({
        title: `Prerequisite Diagnostic: ${prereqChapter.title} -> ${chapter.title}`,
        mode: "diagnostic",
        subjectId: chapter.subjectId,
        chapterId: prereqChapter.id,
        prerequisiteChapterId: prereqChapter.id,
        targetChapterId: chapter.id,
        questions,
        passPercent: missingItem.dependency.minDiagnosticPercent || 60,
      });

      const durationSeconds = Math.max(
        10,
        Math.round((Date.now() - startedAtMs) / 1000)
      );
      const graded = await gradeAssessmentSubmission({
        assessment,
        questions,
        answers,
        durationSeconds,
      });

      const saved = await saveAssessmentOutcome({
        assessment,
        attempts: graded.attempts,
        result: graded.result,
        mistakes: graded.mistakes,
      });

      setLastResult(graded.result);
      setXpAwarded(saved.xpAwarded);
      setPhase("result");
      if (graded.result.passed) {
        onUnlocked?.();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualOverride = async () => {
    const prereqChapter = missingItem?.prerequisiteChapter;
    if (!missingItem || !prereqChapter || !overrideWarningChecked) return;
    await recordPrerequisiteUnlock({
      chapterId: chapter.id,
      prerequisiteChapterId: prereqChapter.id,
      method: "manual_override",
      warningAcknowledged: true,
    });
    setOverrideNotice(
      `Manual override recorded for "${chapter.title}". Note: "${prereqChapter.title}" was NOT marked mastered.`
    );
    setOverrideWarningChecked(false);
    onUnlocked?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prereq-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-5 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-600 dark:text-amber-400">
              {prereqEval.isLocked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-sky-500" />
              )}
              <span>
                {prereqEval.isLocked
                  ? "Prerequisite Gate Active"
                  : "Prerequisites Satisfied / Unlocked"}
              </span>
            </div>
            <h3
              id="prereq-dialog-title"
              className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50"
            >
              {chapter.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {subject.name} · Conceptual readiness check before advancing
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prerequisite dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {overrideNotice ? (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-300">
            {overrideNotice}
          </div>
        ) : null}

        {phase === "overview" ? (
          <div className="space-y-5">
            {prereqEval.missingRequirements.length === 0 ? (
              <div className="p-4 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-800 dark:text-sky-200 flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  All verified prerequisite dependencies for this chapter are currently satisfied or unlocked.
                </span>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Missing Prerequisite Requirement
                  {prereqEval.missingRequirements.length > 1 ? "s" : ""}:
                </p>

                {prereqEval.missingRequirements.map((req, idx) => (
                  <div
                    key={req.dependency.id}
                    onClick={() => setActivePrereqIdx(idx)}
                    className={`p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                      idx === activePrereqIdx
                        ? "bg-amber-500/8 border-amber-500/45"
                        : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Required: {req.prerequisiteChapter?.title ?? "Prerequisite Chapter"}
                      </span>
                      <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                        {req.prerequisiteChapter?.progressPercent ?? 0}% complete · Pass{" "}
                        {req.dependency.minDiagnosticPercent}%+
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">Concept focus:</span>{" "}
                      {req.dependency.requiredConcept}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {req.dependency.reason} ({req.dependency.sourceLabel})
                    </p>
                  </div>
                ))}

                {missingItem ? (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleStartDiagnostic}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        Take Prerequisite Diagnostic ({missingItem.dependency.minDiagnosticPercent}%+ to unlock)
                      </span>
                    </button>
                  </div>
                ) : null}

                {/* Manual Override with Explicit Warning */}
                {missingItem ? (
                  <div className="p-4 rounded-xl border border-rose-300/70 dark:border-rose-800/60 bg-rose-500/5 space-y-3">
                    <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                      <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                      <div>
                        <span className="font-semibold">Manual Override Option:</span>{" "}
                        Skipping the diagnostic unlocks{" "}
                        <span className="font-semibold">{chapter.title}</span> immediately,
                        but does NOT count as prerequisite mastery or diagnostic pass for Academic Level advancement.
                      </div>
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={overrideWarningChecked}
                        onChange={(e) => setOverrideWarningChecked(e.target.checked)}
                        className="mt-0.5 accent-rose-600"
                      />
                      <span>
                        I understand skipping foundational mastery increases risk in derivations/numericals and does not mark the prerequisite as mastered.
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={!overrideWarningChecked}
                      onClick={handleManualOverride}
                      className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-rose-400/70 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40 transition-colors"
                    >
                      Override Lock & Proceed
                    </button>
                  </div>
                ) : null}
              </div>
            )}

            {/* Unlock History */}
            {chapterUnlocks.length > 0 ? (
              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <History className="w-3.5 h-3.5 text-violet-500" />
                  <span>Unlock History</span>
                </div>
                <div className="space-y-1.5">
                  {chapterUnlocks.map((u) => (
                    <div
                      key={u.id}
                      className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2"
                    >
                      <span>
                        {u.method === "diagnostic"
                          ? `Diagnostic Passed (${u.scorePercent ?? 0}%)`
                          : u.method === "manual_override"
                            ? "Manual Override (warning acknowledged)"
                            : "Prerequisite Mastered"}
                      </span>
                      <span className="font-mono tabular-nums text-[11px]">
                        {u.unlockedAt.slice(0, 10)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {phase === "loading" ? (
          <div className="py-10 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
            Preparing 4-question prerequisite diagnostic check...
          </div>
        ) : null}

        {phase === "testing" ? (
          <div className="space-y-4">
            {generationNotice ? (
              <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
                {generationNotice}
              </div>
            ) : null}

            <div className="space-y-4">
              {questions.map((q, idx) => {
                const draft = answers[q.id] ?? {};
                const objective = isObjectiveQuestion(q);
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        Q{idx + 1} · {q.topic} · {q.category}
                      </span>
                      <span>
                        {q.marks} {q.marks === 1 ? "mark" : "marks"}
                      </span>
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
                              name={`diag-${q.id}`}
                              checked={draft.selectedOptionIndex === optIdx}
                              onChange={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: { ...prev[q.id], selectedOptionIndex: optIdx },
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
                        rows={3}
                        value={draft.studentAnswer ?? ""}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [q.id]: { ...prev[q.id], studentAnswer: e.target.value },
                          }))
                        }
                        placeholder="Write your concise step-by-step response..."
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPhase("overview")}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                Back
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitDiagnostic}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
              >
                {submitting ? "Evaluating..." : "Submit Diagnostic"}
              </button>
            </div>
          </div>
        ) : null}

        {phase === "result" && lastResult ? (
          <div className="space-y-4">
            <div
              className={`p-4 rounded-xl border space-y-2 ${
                lastResult.passed
                  ? "bg-sky-500/10 border-sky-500/40"
                  : "bg-rose-500/10 border-rose-500/40"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
                  {lastResult.passed ? (
                    <CheckCircle2 className="w-4 h-4 text-sky-500" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-500" />
                  )}
                  <span>
                    {lastResult.passed
                      ? `Diagnostic Passed (${lastResult.scorePercent}%) — Chapter Unlocked`
                      : `Diagnostic Score ${lastResult.scorePercent}% (Required ${missingItem?.dependency.minDiagnosticPercent ?? 60}%)`}
                  </span>
                </div>
                {xpAwarded > 0 ? (
                  <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
                    +{xpAwarded} XP
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {lastResult.correctCount} of {lastResult.totalQuestions} questions correct.
              </p>
              {lastResult.weakTopics.length > 0 ? (
                <p className="text-xs text-rose-700 dark:text-rose-300">
                  Weak concepts identified: {lastResult.weakTopics.join(", ")}. Review these before attempting numericals.
                </p>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2">
              {!lastResult.passed ? (
                <button
                  type="button"
                  onClick={handleStartDiagnostic}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retake Diagnostic</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
