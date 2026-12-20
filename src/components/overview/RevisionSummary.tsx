import React, { useRef, useState } from "react";
import { ArrowRight, Check, ListChecks, Play } from "lucide-react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import { getSubjectById } from "../../data/curriculum";
import { toggleStudyTaskComplete } from "../../db/studyArcDb";
import type {
  ActiveTab,
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  RevisionItemRecord,
  StudyTaskRecord,
  SubjectRecord,
} from "../../types";
import { getSubjectVisualTheme } from "../../utils/subjectTheme";
import { calculateTaskCompletionXp } from "../../utils/xpEngine";
import { DailyRevisionBlock } from "../DailyRevisionBlock";

interface RevisionSummaryProps {
  todayIso: string;
  todayTasks: StudyTaskRecord[];
  overdueTasksCount: number;
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  onNavigateTab: (tab: ActiveTab) => void;
  onStartFocusFromTask: (task: StudyTaskRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
}

export const RevisionSummary: React.FC<RevisionSummaryProps> = ({
  todayIso,
  todayTasks,
  overdueTasksCount,
  snapshot,
  subjects,
  revisions,
  mistakes,
  exams,
  onNavigateTab,
  onStartFocusFromTask,
  onPracticeChapter,
}) => {
  const [togglingTaskIds, setTogglingTaskIds] = useState<Set<string>>(
    () => new Set()
  );
  const togglingTasksRef = useRef<Set<string>>(new Set());

  const handleToggleTodayTask = async (taskId: string) => {
    if (togglingTasksRef.current.has(taskId)) return;
    togglingTasksRef.current.add(taskId);
    setTogglingTaskIds((prev) => new Set(prev).add(taskId));
    try {
      await toggleStudyTaskComplete(taskId);
    } finally {
      togglingTasksRef.current.delete(taskId);
      setTogglingTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Today's Planned Study Tasks */}
      <section className="lg:col-span-6 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Today&apos;s Planned Tasks
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {todayIso} ·{" "}
              {overdueTasksCount > 0 ? (
                <span className="text-rose-600 dark:text-rose-400 font-medium">
                  {overdueTasksCount} overdue in Planner
                </span>
              ) : (
                "No overdue tasks"
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("planner")}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
          >
            <span>Open Planner</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {todayTasks.length === 0 ? (
          <div className="py-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
            <ListChecks className="w-5 h-5 mx-auto text-slate-400" />
            <p>No study tasks scheduled for today ({todayIso}).</p>
            <button
              type="button"
              onClick={() => onNavigateTab("planner")}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Plan Today&apos;s Study Block
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {todayTasks.slice(0, 5).map((task) => {
              const subj = getSubjectById(task.subjectId, subjects);
              const theme = getSubjectVisualTheme(task.subjectId);
              const xpReward =
                task.status === "completed" &&
                typeof task.xpAwardedAmount === "number" &&
                task.xpAwardedAmount > 0
                  ? task.xpAwardedAmount
                  : calculateTaskCompletionXp(task.priority);
              const isToggling = togglingTaskIds.has(task.id);
              return (
                <div
                  key={task.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => handleToggleTodayTask(task.id)}
                      aria-label={`Toggle ${task.title}`}
                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                        task.status === "completed"
                          ? "bg-sky-600 border-sky-600 text-white"
                          : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                      }`}
                    >
                      {task.status === "completed" ? (
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      ) : null}
                    </button>
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-semibold ${theme.textClass}`}>
                          {subj.shortName}
                        </span>{" "}
                        · {task.priority} · {task.plannedMinutes}m · +{xpReward}{" "}
                        XP
                      </div>
                      <div
                        className={`text-sm font-medium truncate ${
                          task.status === "completed"
                            ? "line-through text-slate-400 dark:text-slate-500"
                            : "text-slate-900 dark:text-slate-100"
                        }`}
                      >
                        {task.title}
                      </div>
                    </div>
                  </div>
                  {task.status === "pending" ? (
                    <button
                      type="button"
                      onClick={() => onStartFocusFromTask(task)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      <span>Focus</span>
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Permanent Daily Revision Block */}
      <div className="lg:col-span-6">
        <DailyRevisionBlock
          snapshot={snapshot}
          subjects={subjects}
          revisions={revisions}
          mistakes={mistakes}
          exams={exams}
          compact
          onPracticeChapter={onPracticeChapter}
          onOpenRevisionsTab={() => onNavigateTab("revisions")}
        />
      </div>
    </div>
  );
};
