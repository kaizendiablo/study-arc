import React from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import {
  formatDurationLabel,
  getCommitmentDurationMinutes,
} from "../../planner/availabilityEngine";
import type { CommitmentItem } from "../../types";

interface CommitmentListProps {
  commitments: CommitmentItem[];
  onUpdate: (id: string, patch: Partial<CommitmentItem>) => void;
  onDelete: (id: string) => void;
}

export const CommitmentList: React.FC<CommitmentListProps> = ({
  commitments,
  onUpdate,
  onDelete,
}) => {
  const fixedCommitments = commitments.filter((c) => c.flexibility === "fixed");
  const flexibleCommitments = commitments.filter(
    (c) => c.flexibility === "flexible"
  );

  const renderCommitmentRow = (item: CommitmentItem) => {
    const dur = getCommitmentDurationMinutes(item);
    return (
      <div
        key={item.id}
        className={`p-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          item.cancelled
            ? "bg-slate-100/70 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800/70 opacity-60"
            : item.ambiguous
              ? "bg-amber-500/8 border-amber-500/45"
              : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800"
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={item.label}
              onChange={(e) => onUpdate(item.id, { label: e.target.value })}
              aria-label="Commitment label"
              className={`font-medium bg-transparent border-b border-transparent focus:border-sky-500 focus:outline-none text-slate-900 dark:text-slate-100 min-w-[140px] ${
                item.cancelled ? "line-through" : ""
              }`}
            />
            <span className="text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {item.category.replace("_", " ")}
            </span>
            {item.source === "recurring" ? (
              <span className="text-[10px] text-slate-500">recurring</span>
            ) : null}
            {item.ambiguous ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3 h-3" />
                Needs clarification
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="time"
              value={item.startTime ?? ""}
              onChange={(e) =>
                onUpdate(item.id, {
                  startTime: e.target.value || null,
                  ambiguous: false,
                })
              }
              aria-label={`${item.label} start time`}
              className="px-2 py-0.5 font-mono text-[11px] bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
            />
            <span className="text-slate-400">to</span>
            <input
              type="time"
              value={item.endTime ?? ""}
              onChange={(e) =>
                onUpdate(item.id, {
                  endTime: e.target.value || null,
                  ambiguous: false,
                })
              }
              aria-label={`${item.label} end time`}
              className="px-2 py-0.5 font-mono text-[11px] bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
            />
            <span className="font-mono text-[11px] text-slate-500">
              {dur > 0 ? formatDurationLabel(dur) : "untimed"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={() =>
              onUpdate(item.id, {
                flexibility:
                  item.flexibility === "fixed" ? "flexible" : "fixed",
              })
            }
            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
              item.flexibility === "fixed"
                ? "border-rose-500/35 text-rose-600 dark:text-rose-400 bg-rose-500/8"
                : "border-sky-500/35 text-sky-600 dark:text-sky-400 bg-sky-500/8"
            }`}
          >
            {item.flexibility === "fixed" ? "Fixed" : "Flexible"}
          </button>
          <button
            type="button"
            onClick={() => onUpdate(item.id, { cancelled: !item.cancelled })}
            className="px-2 py-1 rounded text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {item.cancelled ? "Restore" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={() => onDelete(item.id)}
            aria-label={`Remove ${item.label}`}
            className="p-1.5 rounded text-slate-400 hover:text-rose-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-rose-600 dark:text-rose-400">
          Fixed Commitments ({fixedCommitments.length})
        </h4>
        {fixedCommitments.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">
            No fixed commitments for this day.
          </p>
        ) : (
          <div className="space-y-2">
            {fixedCommitments.map(renderCommitmentRow)}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-sky-600 dark:text-sky-400">
          Flexible Commitments ({flexibleCommitments.length})
        </h4>
        {flexibleCommitments.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">
            No flexible commitments added.
          </p>
        ) : (
          <div className="space-y-2">
            {flexibleCommitments.map(renderCommitmentRow)}
          </div>
        )}
      </div>
    </div>
  );
};
