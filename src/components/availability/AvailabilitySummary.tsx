import React from "react";
import { AlertTriangle, Clock } from "lucide-react";
import {
  formatDurationLabel,
  formatTime12h,
  type calculateAvailableStudyWindow,
} from "../../planner/availabilityEngine";
import type { AvailabilityNotice } from "./shared";

interface AvailabilitySummaryProps {
  budgetSummary: ReturnType<typeof calculateAvailableStudyWindow>;
  notice: AvailabilityNotice | null;
}

export const AvailabilitySummary: React.FC<AvailabilitySummaryProps> = ({
  budgetSummary,
  notice,
}) => {
  const modeStyles =
    budgetSummary.availabilityMode === "low"
      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
      : budgetSummary.availabilityMode === "high"
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
        : "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35";

  return (
    <>
      {/* Live Available Study-Time Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Declared Cap</div>
          <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            {formatDurationLabel(budgetSummary.declaredStudyMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Fixed Blocked</div>
          <div className="font-mono text-sm font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
            {formatDurationLabel(budgetSummary.fixedMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Flexible</div>
          <div className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400 mt-0.5">
            {formatDurationLabel(budgetSummary.flexibleMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Buffers</div>
          <div className="font-mono text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
            {budgetSummary.bufferMinutes}m
          </div>
        </div>
        <div className="p-3 rounded-xl bg-violet-500/8 border border-violet-500/35">
          <div className="text-[11px] text-violet-700 dark:text-violet-300">
            Net Usable Budget
          </div>
          <div className="font-mono text-sm font-bold text-violet-700 dark:text-violet-200 mt-0.5">
            {formatDurationLabel(budgetSummary.effectiveStudyBudgetMinutes)}
          </div>
        </div>
        <div className={`p-3 rounded-xl border ${modeStyles}`}>
          <div className="text-[11px] opacity-80">Strategy Mode</div>
          <div className="font-display text-sm font-semibold capitalize mt-0.5">
            {budgetSummary.availabilityMode}
            <span className="font-normal text-[11px] ml-1 opacity-80">
              {budgetSummary.availabilityMode === "low"
                ? "(triage)"
                : budgetSummary.availabilityMode === "high"
                  ? "(mock+)"
                  : "(balanced)"}
            </span>
          </div>
        </div>
      </div>

      {/* Free Clock Windows */}
      {budgetSummary.freeSlots.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <Clock className="w-3.5 h-3.5" />
            Free windows:
          </span>
          {budgetSummary.freeSlots.map((slot) => (
            <span
              key={`${slot.startTime}-${slot.endTime}`}
              className="px-2 py-0.5 rounded-md font-mono text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
            >
              {formatTime12h(slot.startTime)}–{formatTime12h(slot.endTime)} (
              {formatDurationLabel(slot.durationMinutes)})
            </span>
          ))}
        </div>
      ) : null}

      {/* Conflict / Ambiguity Warnings */}
      {budgetSummary.conflictWarnings.length > 0 ? (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          {budgetSummary.conflictWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      ) : null}

      {notice ? (
        <div
          className={`p-3 rounded-xl text-xs border ${
            notice.type === "warning"
              ? "bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200"
              : notice.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-200"
                : "bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-200"
          }`}
        >
          {notice.text}
        </div>
      ) : null}
    </>
  );
};
