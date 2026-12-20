import React from "react";
import type { ChapterStatus } from "../../types";
import { STATUS_OPTIONS } from "./shared";

interface ChapterStatusControlProps {
  chapterTitle: string;
  status: ChapterStatus;
  progressPercent: number;
  onStatusChange: (status: ChapterStatus) => void;
  onPercentChange: (percent: number) => void;
}

export const ChapterStatusControl: React.FC<ChapterStatusControlProps> = ({
  chapterTitle,
  status,
  progressPercent,
  onStatusChange,
  onPercentChange,
}) => {
  return (
    <>
      <select
        aria-label={`Status for ${chapterTitle}`}
        value={status}
        onChange={(e) => onStatusChange(e.target.value as ChapterStatus)}
        className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
      >
        {STATUS_OPTIONS.map((st) => (
          <option key={st} value={st}>
            {st}
          </option>
        ))}
      </select>

      <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700/90 rounded-lg">
        <input
          type="number"
          min={0}
          max={100}
          aria-label={`Completion percent for ${chapterTitle}`}
          value={progressPercent}
          onChange={(e) => onPercentChange(Number(e.target.value))}
          className="w-11 text-right font-mono tabular-nums text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
        />
        <span className="font-mono text-xs text-slate-500">%</span>
      </div>
    </>
  );
};
