import React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  ShieldCheck,
  X,
} from "lucide-react";
import { getSubjectById } from "../../data/curriculum";
import { dismissScheduleRecommendation } from "../../db/studyArcDb";
import {
  formatDurationLabel,
  formatTime12h,
} from "../../planner/availabilityEngine";
import type {
  ProposedScheduleBlock,
  ScheduleRecommendationRecord,
  SubjectRecord,
} from "../../types";
import { getSubjectVisualTheme } from "../../utils/subjectTheme";

interface ScheduleRecommendationPreviewProps {
  activeProposal: ScheduleRecommendationRecord;
  subjects: SubjectRecord[];
  conflictCount: number;
  isGenerating: boolean;
  isApplying: boolean;
  approveReplacePending: boolean;
  editedMinutes: Record<string, number>;
  isBlockSelected: (blk: ProposedScheduleBlock) => boolean;
  onToggleBlock: (blk: ProposedScheduleBlock) => void;
  onEditMinutes: (tempId: string, minutes: number) => void;
  onToggleReplacePending: (checked: boolean) => void;
  onRegenerate: () => void;
  onApprove: () => void;
}

export const ScheduleRecommendationPreview: React.FC<
  ScheduleRecommendationPreviewProps
> = ({
  activeProposal,
  subjects,
  conflictCount,
  isGenerating,
  isApplying,
  approveReplacePending,
  editedMinutes,
  isBlockSelected,
  onToggleBlock,
  onEditMinutes,
  onToggleReplacePending,
  onRegenerate,
  onApprove,
}) => {
  return (
    <div className="p-4 rounded-xl border border-violet-400/50 bg-violet-500/5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
            <span>
              Pending Student Approval ·{" "}
              {activeProposal.engineMode === "ai_assisted"
                ? "AI-Assisted Proposal"
                : "Offline Rule-Based Proposal"}
            </span>
            {activeProposal.availabilityMode ? (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono uppercase bg-violet-500/15 border border-violet-400/35">
                {activeProposal.availabilityMode} mode ·{" "}
                {formatDurationLabel(activeProposal.dailyAvailableMinutes)}
              </span>
            ) : null}
            {conflictCount === 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="w-3 h-3" />0 fixed commitment conflicts
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                <AlertTriangle className="w-3 h-3" />
                {conflictCount} conflict(s)
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {activeProposal.summaryReason}
          </p>
          {activeProposal.examStrategyNote ? (
            <p className="text-[11px] text-sky-700 dark:text-sky-300">
              {activeProposal.examStrategyNote}
            </p>
          ) : null}
          {activeProposal.clarificationWarnings &&
          activeProposal.clarificationWarnings.length > 0 ? (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 space-y-0.5">
              {activeProposal.clarificationWarnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isGenerating || isApplying}
            onClick={onRegenerate}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>Regenerate</span>
          </button>
          <button
            type="button"
            disabled={isApplying}
            onClick={() => void dismissScheduleRecommendation(activeProposal.id)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
            <span>Dismiss</span>
          </button>
          <button
            type="button"
            disabled={isApplying}
            onClick={onApprove}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isApplying ? "Applying..." : "Approve & Apply"}</span>
          </button>
        </div>
      </div>

      {activeProposal.replacesPendingTasks &&
      activeProposal.replaceCandidateTaskIds &&
      activeProposal.replaceCandidateTaskIds.length > 0 ? (
        <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-900 dark:text-amber-200 cursor-pointer">
          <input
            type="checkbox"
            checked={approveReplacePending}
            onChange={(e) => onToggleReplacePending(e.target.checked)}
            className="mt-0.5 rounded border-amber-500 text-amber-600 focus:ring-amber-500"
          />
          <span>
            <span className="font-semibold">
              Replace {activeProposal.replaceCandidateTaskIds.length} existing
              pending task(s) only
            </span>{" "}
            (preserves all completed tasks, earned XP, and historical overdue
            tasks). Leave unchecked to keep old pending tasks alongside these
            blocks.
          </span>
        </label>
      ) : null}

      {activeProposal.unscheduledPendingTasks &&
      activeProposal.unscheduledPendingTasks.length > 0 ? (
        <div className="p-3 rounded-xl bg-rose-500/8 border border-rose-500/30 text-xs text-rose-900 dark:text-rose-200 space-y-1.5">
          <div className="font-semibold">
            Could not fit inside updated budget (
            {activeProposal.unscheduledPendingTasks.length} pending task(s)):
          </div>
          <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
            {activeProposal.unscheduledPendingTasks.map((ut) => (
              <li key={ut.taskId}>
                <span className="font-medium">{ut.title}</span> (
                {ut.plannedMinutes}m · {ut.plannedDate})
              </li>
            ))}
          </ul>
          <p className="text-[11px] opacity-85">
            These pending tasks will not be silently discarded unless you
            approve replacing them above.
          </p>
        </div>
      ) : null}

      <div className="space-y-2.5">
        {activeProposal.blocks.map((blk) => {
          const selected = isBlockSelected(blk);
          const subj = getSubjectById(blk.subjectId, subjects);
          const theme = getSubjectVisualTheme(blk.subjectId);
          const mins = editedMinutes[blk.tempId] ?? blk.plannedMinutes;
          return (
            <div
              key={blk.tempId}
              className={`p-3.5 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                selected
                  ? "bg-white dark:bg-[#0D1426] border-sky-500/45"
                  : "bg-slate-50/70 dark:bg-[#080D1B]/60 border-slate-200/70 dark:border-slate-800 opacity-65"
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => onToggleBlock(blk)}
                  className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    selected
                      ? "bg-sky-600 border-sky-600 text-white"
                      : "border-slate-300 dark:border-slate-600"
                  }`}
                >
                  {selected ? (
                    <Check className="w-3 h-3 stroke-[2.5]" />
                  ) : null}
                </button>

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${theme.textClass}`}>
                      {subj.shortName}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-violet-600 dark:text-violet-400 font-medium">
                      {blk.taskType}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {blk.plannedDate}
                    </span>
                    {blk.startTime && blk.endTime ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono text-emerald-600 dark:text-emerald-400">
                          <Clock className="w-3 h-3" />
                          {formatTime12h(blk.startTime)}–
                          {formatTime12h(blk.endTime)}
                        </span>
                      </>
                    ) : null}
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">{blk.priority}</span>
                    {blk.isEssentialRevision ? (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Essential Revision
                      </span>
                    ) : null}
                    {blk.isMockPrep ? (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        Mock Prep
                      </span>
                    ) : null}
                  </div>
                  <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {blk.title}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {blk.reason} <span className="font-medium">Goal:</span>{" "}
                    {blk.completionCriteria}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                <input
                  type="number"
                  min={10}
                  max={180}
                  step={5}
                  aria-label={`Duration for ${blk.title}`}
                  value={mins}
                  onChange={(e) =>
                    onEditMinutes(
                      blk.tempId,
                      Math.max(
                        10,
                        Math.min(180, Number(e.target.value) || blk.plannedMinutes)
                      )
                    )
                  }
                  className="w-16 px-2 py-1 text-xs font-mono text-right bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700 rounded"
                />
                <span className="text-xs font-mono text-slate-500">m</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
