import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Edit3,
  Play,
  Trash2,
} from "lucide-react";
import { getSubjectById } from "../../data/curriculum";
import {
  clearTaskCurriculumReviewFlag,
  deleteStudyTask,
  toggleStudyTaskComplete,
} from "../../db/studyArcDb";
import { formatTime12h } from "../../planner/availabilityEngine";
import type { StudyTaskRecord, SubjectRecord, TaskPriority } from "../../types";
import { getSubjectVisualTheme } from "../../utils/subjectTheme";
import { calculateTaskCompletionXp } from "../../utils/xpEngine";

function priorityTextClass(priority: TaskPriority): string {
  switch (priority) {
    case "High":
      return "text-rose-600 dark:text-rose-400";
    case "Medium":
      return "text-amber-600 dark:text-amber-400";
    case "Low":
      return "text-sky-600 dark:text-sky-400";
  }
}

interface TaskListProps {
  tasks: StudyTaskRecord[];
  subjects: SubjectRecord[];
  todayIso: string;
  onStartFocusFromTask: (task: StudyTaskRecord) => void;
  onEditTask: (task: StudyTaskRecord) => void;
  onOpenCreateModal: () => void;
}

export const TaskList: React.FC<TaskListProps> = ({
  tasks,
  subjects,
  todayIso,
  onStartFocusFromTask,
  onEditTask,
  onOpenCreateModal,
}) => {
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const togglingRef = useRef<Set<string>>(new Set());

  const handleToggleComplete = async (taskId: string) => {
    if (togglingRef.current.has(taskId)) return;
    togglingRef.current.add(taskId);
    setTogglingIds((prev) => new Set(prev).add(taskId));
    try {
      await toggleStudyTaskComplete(taskId);
    } finally {
      togglingRef.current.delete(taskId);
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  if (tasks.length === 0) {
    return (
      <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-10 text-center space-y-3">
        <Calendar className="w-6 h-6 mx-auto text-slate-400" />
        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          No study tasks scheduled for this view
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Add a planned study block for today or switch to All Dates to inspect
          every scheduled task.
        </p>
        <button
          type="button"
          onClick={onOpenCreateModal}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
        >
          Add Study Task
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {tasks.map((task) => {
        const subj = getSubjectById(task.subjectId, subjects);
        const theme = getSubjectVisualTheme(task.subjectId);
        const isCompleted = task.status === "completed";
        const isOverdue = !isCompleted && task.plannedDate < todayIso;
        const taskXp =
          isCompleted &&
          typeof task.xpAwardedAmount === "number" &&
          task.xpAwardedAmount > 0
            ? task.xpAwardedAmount
            : calculateTaskCompletionXp(task.priority);
        const isToggling = togglingIds.has(task.id);

        return (
          <article
            key={task.id}
            className={`bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border rounded-2xl p-4 sm:p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
              isOverdue
                ? "border-rose-300 dark:border-rose-800/70"
                : "border-slate-200/90 dark:border-slate-800/90"
            }`}
          >
            <div className="flex items-start gap-3.5 min-w-0 flex-1">
              <button
                type="button"
                disabled={isToggling}
                onClick={() => handleToggleComplete(task.id)}
                aria-label={
                  isCompleted
                    ? `Mark ${task.title} as pending`
                    : `Mark ${task.title} as completed`
                }
                className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                  isCompleted
                    ? "bg-sky-600 border-sky-600 text-white"
                    : "border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-[#080D1B] hover:border-sky-500"
                }`}
              >
                {isCompleted ? (
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                ) : null}
              </button>

              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className={`font-semibold ${theme.textClass}`}>
                    {subj.shortName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[220px]">
                    {task.chapterTitle}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-medium ${priorityTextClass(task.priority)}`}
                  >
                    {task.priority} Priority
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {task.plannedDate}
                  </span>
                  {task.scheduledStartTime && task.scheduledEndTime ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {formatTime12h(task.scheduledStartTime)}–
                        {formatTime12h(task.scheduledEndTime)}
                      </span>
                    </>
                  ) : null}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {task.plannedMinutes}m
                  </span>
                  {task.taskType ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-violet-600 dark:text-violet-400">
                        {task.taskType}
                      </span>
                    </>
                  ) : null}
                  {isOverdue ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="w-3 h-3" />
                        Overdue
                      </span>
                    </>
                  ) : null}
                </div>

                <h3
                  className={`font-display text-sm sm:text-base font-semibold ${
                    isCompleted
                      ? "line-through text-slate-400 dark:text-slate-500"
                      : "text-slate-900 dark:text-slate-50"
                  }`}
                >
                  {task.title}
                </h3>

                {task.reason || task.completionCriteria ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {task.reason ? `${task.reason} ` : ""}
                    {task.completionCriteria
                      ? `Criteria: ${task.completionCriteria}`
                      : ""}
                  </p>
                ) : task.notes ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {task.notes}
                  </p>
                ) : null}

                {task.curriculumReviewFlag ? (
                  <div className="mt-1.5 inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {task.curriculumReviewReason ||
                        "CBSE syllabus updated for this chapter — please review task scope."}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void clearTaskCurriculumReviewFlag(task.id)
                      }
                      className="underline font-medium hover:opacity-80"
                    >
                      Dismiss
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400 mr-1 whitespace-nowrap">
                +{taskXp} XP
              </span>

              {!isCompleted ? (
                <button
                  type="button"
                  onClick={() => onStartFocusFromTask(task)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                >
                  <Play className="w-3 h-3" />
                  <span>Focus</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => onEditTask(task)}
                aria-label={`Edit ${task.title}`}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => deleteStudyTask(task.id)}
                aria-label={`Delete ${task.title}`}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};
