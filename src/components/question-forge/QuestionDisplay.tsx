import React from "react";
import { Bookmark } from "lucide-react";
import type { QuestionRecord, QuestionSourceType } from "../../types";

function sourceBadgeLabel(
  source: QuestionSourceType,
  pyqYear?: string,
  verificationStatus?: QuestionRecord["verificationStatus"]
): string {
  switch (source) {
    case "ai_generated":
      return "AI-Generated Practice";
    case "verified_pyq":
      if (verificationStatus === "official_verified") {
        return pyqYear ? `Official Verified PYQ (${pyqYear})` : "Official Verified PYQ";
      }
      return pyqYear
        ? `User-Entered PYQ (${pyqYear} · Unverified)`
        : "User-Entered PYQ (Unverified)";
    case "manual_local":
      return "Local / Manual Practice";
  }
}

interface QuestionDisplayProps {
  question: QuestionRecord;
  index: number;
  isBookmarked: boolean;
  onToggleBookmark: () => void;
}

export const QuestionDisplay: React.FC<QuestionDisplayProps> = ({
  question,
  index,
  isBookmarked,
  onToggleBookmark,
}) => {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
        <span>
          Q{index + 1} · {question.chapterTitle} · {question.topic} ·{" "}
          {question.category} · {question.difficulty} · {question.marks}m
        </span>
        <div className="flex items-center gap-2">
          <span className="text-sky-700 dark:text-sky-400">
            {sourceBadgeLabel(
              question.sourceType,
              question.pyqYearLabel,
              question.verificationStatus
            )}
          </span>
          <button
            type="button"
            onClick={onToggleBookmark}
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
        {question.prompt}
      </p>
    </>
  );
};
