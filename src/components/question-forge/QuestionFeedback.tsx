import React from "react";
import { RotateCcw, ShieldAlert } from "lucide-react";
import type {
  AssessmentResultRecord,
  MistakeRecord,
  QuestionAttemptRecord,
  QuestionRecord,
} from "../../types";

export interface SubmissionOutcomeState {
  result: AssessmentResultRecord;
  attempts: QuestionAttemptRecord[];
  mistakes: MistakeRecord[];
  xpAwarded: number;
}

interface QuestionFeedbackProps {
  activeQuestions: QuestionRecord[];
  submissionOutcome: SubmissionOutcomeState;
  onRetry: () => void;
}

export const QuestionFeedback: React.FC<QuestionFeedbackProps> = ({
  activeQuestions,
  submissionOutcome,
  onRetry,
}) => {
  return (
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
            {submissionOutcome.xpAwarded === 0 &&
            submissionOutcome.result.retakeOfAssessmentId
              ? "0 XP (retake recorded independently)"
              : submissionOutcome.xpAwarded === 0 &&
                  submissionOutcome.result.xpEligible === false
                ? "0 XP (assessment only)"
                : `+${submissionOutcome.xpAwarded} XP recorded`}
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
                  Q{idx + 1} · {q.category} · {ev.marksAwarded}/{ev.maxMarks}{" "}
                  marks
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
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Retry Same Set</span>
        </button>
      </div>
    </div>
  );
};
