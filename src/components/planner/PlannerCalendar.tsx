import React from "react";
import { Plus } from "lucide-react";
import { isValidIsoCalendarDate } from "../../db/studyArcDb";
import type { StudyTaskRecord } from "../../types";

export type PlanScope = "daily" | "weekly" | "all";
export type TaskFilter = "all" | "pending" | "overdue" | "completed";

interface PlannerCalendarProps {
  scope: PlanScope;
  selectedDate: string;
  todayIso: string;
  statusFilter: TaskFilter;
  counts: {
    all: number;
    pending: number;
    overdue: number;
    completed: number;
  };
  weekRange: {
    weekStartIso: string;
    weekEndIso: string;
    days: string[];
  };
  scopedTasks: StudyTaskRecord[];
  allTasks: StudyTaskRecord[];
  onScopeChange: (scope: PlanScope) => void;
  onDateChange: (dateIso: string) => void;
  onStatusFilterChange: (filter: TaskFilter) => void;
  onOpenCreateModal: () => void;
}

export const PlannerCalendar: React.FC<PlannerCalendarProps> = ({
  scope,
  selectedDate,
  todayIso,
  statusFilter,
  counts,
  weekRange,
  scopedTasks,
  allTasks,
  onScopeChange,
  onDateChange,
  onStatusFilterChange,
  onOpenCreateModal,
}) => {
  return (
    <>
      {/* Planner Command Header */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Daily & Weekly Study Planner
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schedule subject tasks, track overdue work, and earn single-claim
              completion XP
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Study Task</span>
          </button>
        </div>

        {/* Scope + Date + Filter Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800/90 rounded-lg">
              {(
                [
                  { id: "daily", label: "Daily Plan" },
                  { id: "weekly", label: "Weekly Plan" },
                  { id: "all", label: "All Dates" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onScopeChange(item.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    scope === item.id
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {scope !== "all" ? (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Planned date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (isValidIsoCalendarDate(e.target.value)) {
                      onDateChange(e.target.value);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                />
                {selectedDate !== todayIso ? (
                  <button
                    type="button"
                    onClick={() => onDateChange(todayIso)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Today
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800/90 rounded-lg self-start lg:self-auto">
            {(
              [
                { id: "all", label: "All", count: counts.all },
                { id: "pending", label: "Pending", count: counts.pending },
                { id: "overdue", label: "Overdue", count: counts.overdue },
                { id: "completed", label: "Completed", count: counts.completed },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onStatusFilterChange(f.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === f.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {f.label}{" "}
                <span className="font-mono tabular-nums opacity-70">
                  ({f.count})
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Weekly Calendar Strip (Shown in Weekly Mode) */}
      {scope === "weekly" ? (
        <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-900 dark:text-slate-100">
              Week Schedule ({weekRange.weekStartIso} to {weekRange.weekEndIso})
            </span>
            <span className="font-mono tabular-nums">
              {scopedTasks.reduce((s, t) => s + t.plannedMinutes, 0)}m planned
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {weekRange.days.map((dayIso) => {
              const dayTasks = allTasks.filter((t) => t.plannedDate === dayIso);
              const dObj = new Date(`${dayIso}T12:00:00`);
              const label = dObj.toLocaleDateString(undefined, {
                weekday: "short",
                day: "numeric",
              });
              const isSelected = dayIso === selectedDate;
              const isToday = dayIso === todayIso;
              return (
                <button
                  key={dayIso}
                  type="button"
                  onClick={() => onDateChange(dayIso)}
                  className={`text-left p-3 rounded-xl border transition-colors ${
                    isSelected
                      ? "bg-sky-500/12 border-sky-500/50 text-slate-900 dark:text-slate-50"
                      : "bg-slate-50/80 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold">{label}</span>
                    {isToday ? (
                      <span className="text-[10px] font-medium text-sky-600 dark:text-sky-400">
                        Today
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    {dayTasks.length} {dayTasks.length === 1 ? "task" : "tasks"}{" "}
                    · {dayTasks.reduce((s, t) => s + t.plannedMinutes, 0)}m
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
    </>
  );
};
