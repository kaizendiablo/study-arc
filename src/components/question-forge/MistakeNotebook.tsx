import React, { useMemo, useState } from "react";
import { CheckCircle2, Wrench } from "lucide-react";
import { getSubjectById } from "../../data/curriculum";
import { markMistakeCorrected } from "../../db/studyArcDb";
import type {
  MistakeCategory,
  MistakeRecord,
  SubjectRecord,
} from "../../types";
import { getSubjectVisualTheme } from "../../utils/subjectTheme";

const MISTAKE_CATEGORIES: MistakeCategory[] = [
  "Conceptual error",
  "Calculation error",
  "Formula error",
  "Misreading the question",
  "Incomplete answer",
  "Time management",
  "Programming or syntax error",
];

interface MistakeNotebookProps {
  mistakes: MistakeRecord[];
  subjects: SubjectRecord[];
  onRePracticeTopic: (mistake: MistakeRecord) => void;
}

export const MistakeNotebook: React.FC<MistakeNotebookProps> = ({
  mistakes,
  subjects,
  onRePracticeTopic,
}) => {
  const [mistakeCatFilter, setMistakeCatFilter] = useState<
    MistakeCategory | "all"
  >("all");
  const [mistakeStatusFilter, setMistakeStatusFilter] = useState<
    "open" | "corrected" | "all"
  >("open");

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

  return (
    <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
            Mistake Notebook
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every incorrect question is logged here so you can diagnose error
            types and fix conceptual gaps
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
                      onClick={() => onRePracticeTopic(m)}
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
                  <span className="font-semibold">
                    Correction & Explanation:
                  </span>{" "}
                  {m.correctAnswerOrExplanation}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
