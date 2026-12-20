import React from "react";
import { History } from "lucide-react";
import { getSubjectById } from "../../data/curriculum";
import type {
  AssessmentResultRecord,
  QuestionAttemptRecord,
  SubjectRecord,
} from "../../types";

interface QuestionHistoryProps {
  attempts: QuestionAttemptRecord[];
  assessmentResults: AssessmentResultRecord[];
  subjects: SubjectRecord[];
}

export const QuestionHistory: React.FC<QuestionHistoryProps> = ({
  attempts,
  assessmentResults,
  subjects,
}) => {
  return (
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
  );
};
