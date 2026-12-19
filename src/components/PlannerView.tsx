import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Edit3,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  DailyAvailabilityRecord,
  ExamEventRecord,
  MistakeRecord,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  TaskPriority,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import {
  clearTaskCurriculumReviewFlag,
  createStudyTask,
  deleteStudyTask,
  isValidIsoCalendarDate,
  toggleStudyTaskComplete,
  updateStudyTask,
} from "../db/studyArcDb";
import { formatTime12h } from "../planner/availabilityEngine";
import { getTodayIso } from "../utils/gamification";
import { getLocalWeekRange } from "../utils/streakEngine";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { calculateTaskCompletionXp } from "../utils/xpEngine";
import {
  AdaptivePlannerView,
  type AvailabilityPlanSignal,
} from "./AdaptivePlannerView";
import { AvailabilityManagerPanel } from "./AvailabilityManagerPanel";
import { DailyRevisionBlock } from "./DailyRevisionBlock";

interface PlannerViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  tasks: StudyTaskRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  recommendations: ScheduleRecommendationRecord[];
  dailyAvailabilityRecords: DailyAvailabilityRecord[];
  weeklyProfile: WeeklyAvailabilityProfileRecord;
  onStartFocusFromTask: (task: StudyTaskRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onOpenRevisionsTab: () => void;
}

type PlanScope = "daily" | "weekly" | "all";
type TaskFilter = "all" | "pending" | "overdue" | "completed";

const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High"];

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

export const PlannerView: React.FC<PlannerViewProps> = ({
  snapshot,
  subjects,
  chapters,
  tasks,
  revisions,
  mistakes,
  exams,
  recommendations,
  dailyAvailabilityRecords,
  weeklyProfile,
  onStartFocusFromTask,
  onPracticeChapter,
  onOpenRevisionsTab,
}) => {
  const todayIso = getTodayIso();
  const [scope, setScope] = useState<PlanScope>("daily");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [statusFilter, setStatusFilter] = useState<TaskFilter>("all");
  const [planRequestSignal, setPlanRequestSignal] =
    useState<AvailabilityPlanSignal | null>(null);

  // Modal state for Add / Edit Task
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTaskRecord | null>(null);
  const [title, setTitle] = useState("");
  const [subjectId, setSubjectId] = useState<SubjectId>("physics");
  const [chapterId, setChapterId] = useState("");
  const [plannedDate, setPlannedDate] = useState(todayIso);
  const [plannedMinutesInput, setPlannedMinutesInput] = useState("25");
  const [priority, setPriority] = useState<TaskPriority>("Medium");
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const togglingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [modalOpen]);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === subjectId),
    [chapters, subjectId]
  );

  const weekRange = useMemo(
    () => getLocalWeekRange(selectedDate || todayIso),
    [selectedDate, todayIso]
  );

  const scopedTasks = useMemo(() => {
    return [...tasks]
      .sort((a, b) => {
        if (a.plannedDate !== b.plannedDate) {
          return a.plannedDate.localeCompare(b.plannedDate);
        }
        const order: Record<TaskPriority, number> = { High: 0, Medium: 1, Low: 2 };
        return order[a.priority] - order[b.priority];
      })
      .filter((t) => {
        if (scope === "daily") return t.plannedDate === selectedDate;
        if (scope === "weekly") {
          return (
            t.plannedDate >= weekRange.weekStartIso &&
            t.plannedDate <= weekRange.weekEndIso
          );
        }
        return true;
      });
  }, [tasks, scope, selectedDate, weekRange]);

  const counts = useMemo(() => {
    let pending = 0;
    let completed = 0;
    for (const t of scopedTasks) {
      if (t.status === "completed") completed += 1;
      else pending += 1;
    }
    const overdue = tasks.filter(
      (t) => t.status === "pending" && t.plannedDate < todayIso
    ).length;
    return {
      all: scopedTasks.length,
      pending,
      overdue,
      completed,
    };
  }, [scopedTasks, tasks, todayIso]);

  const filteredTasks = useMemo(() => {
    const base = statusFilter === "overdue" ? tasks : scopedTasks;
    return base.filter((t) => {
      if (statusFilter === "pending") return t.status === "pending";
      if (statusFilter === "completed") return t.status === "completed";
      if (statusFilter === "overdue") {
        return t.status === "pending" && t.plannedDate < todayIso;
      }
      return true;
    });
  }, [scopedTasks, tasks, statusFilter, todayIso]);

  const openCreateModal = (defaultDate = selectedDate) => {
    const initialSubject = subjects[0]?.id ?? "physics";
    const firstCh = chapters.find((c) => c.subjectId === initialSubject);
    setEditingTask(null);
    setTitle("");
    setSubjectId(initialSubject);
    setChapterId(firstCh?.id ?? "");
    setPlannedDate(isValidIsoCalendarDate(defaultDate) ? defaultDate : todayIso);
    setPlannedMinutesInput("25");
    setPriority("Medium");
    setNotes("");
    setFormError(null);
    setIsSaving(false);
    savingRef.current = false;
    setModalOpen(true);
  };

  const openEditModal = (task: StudyTaskRecord) => {
    const validChapter = chapters.find(
      (c) => c.id === task.chapterId && c.subjectId === task.subjectId
    );
    setEditingTask(task);
    setTitle(task.title);
    setSubjectId(task.subjectId);
    setChapterId(
      validChapter
        ? validChapter.id
        : task.chapterId === "unavailable"
          ? "unavailable"
          : ""
    );
    setPlannedDate(task.plannedDate);
    setPlannedMinutesInput(String(task.plannedMinutes));
    setPriority(task.priority);
    setNotes(task.notes);
    setFormError(null);
    setIsSaving(false);
    savingRef.current = false;
    setModalOpen(true);
  };

  const handleSubjectSelect = (nextSubject: SubjectId) => {
    setSubjectId(nextSubject);
    const firstCh = chapters.find((c) => c.subjectId === nextSubject);
    setChapterId(firstCh?.id ?? "");
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Please enter a study task title.");
      return;
    }

    if (!isValidIsoCalendarDate(plannedDate)) {
      setFormError("Please enter a valid planned date.");
      return;
    }

    const parsedMinutes = Number(plannedMinutesInput.trim());
    if (
      !plannedMinutesInput.trim() ||
      !Number.isFinite(parsedMinutes) ||
      !Number.isInteger(parsedMinutes) ||
      parsedMinutes < 5 ||
      parsedMinutes > 240
    ) {
      setFormError("Duration must be a whole number between 5 and 240 minutes.");
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    try {
      const normalizedDate = plannedDate.trim();
      const targetChapterId = chapterId === "unavailable" ? "" : chapterId;
      if (editingTask) {
        await updateStudyTask(editingTask.id, {
          title: trimmedTitle,
          subjectId,
          chapterId:
            chapterId === "unavailable" && subjectId === editingTask.subjectId
              ? undefined
              : targetChapterId,
          plannedDate: normalizedDate,
          plannedMinutes: parsedMinutes,
          priority,
          notes,
        });
      } else {
        await createStudyTask({
          title: trimmedTitle,
          subjectId,
          chapterId: targetChapterId,
          plannedDate: normalizedDate,
          plannedMinutes: parsedMinutes,
          priority,
          notes,
        });
      }

      if (scope === "daily" && normalizedDate !== selectedDate) {
        setSelectedDate(normalizedDate);
      } else if (
        scope === "weekly" &&
        (normalizedDate < weekRange.weekStartIso ||
          normalizedDate > weekRange.weekEndIso)
      ) {
        setSelectedDate(normalizedDate);
      }
      if (!editingTask && (statusFilter === "completed" || statusFilter === "overdue")) {
        setStatusFilter("all");
      }

      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save study task."
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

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

  return (
    <div className="space-y-6">
      {/* P5 Amendment: Personal Availability & Commitment Manager */}
      <AvailabilityManagerPanel
        selectedDate={selectedDate}
        dailyAvailabilityRecords={dailyAvailabilityRecords}
        weeklyProfile={weeklyProfile}
        onTriggerPlanWithAvailability={({
          availability,
          rescheduleMode,
          rescheduleTrigger,
        }) =>
          setPlanRequestSignal({
            key: Date.now(),
            availability,
            rescheduleMode,
            rescheduleTrigger,
          })
        }
      />

      {/* AI & Rule-Based Adaptive Planner + Exam Tracker */}
      <AdaptivePlannerView
        snapshot={snapshot}
        subjects={subjects}
        tasks={tasks}
        revisions={revisions}
        mistakes={mistakes}
        exams={exams}
        recommendations={recommendations}
        targetDate={selectedDate}
        dailyAvailabilityRecords={dailyAvailabilityRecords}
        weeklyProfile={weeklyProfile}
        planRequestSignal={planRequestSignal}
      />

      {/* Permanent Daily Revision Block */}
      <DailyRevisionBlock
        snapshot={snapshot}
        subjects={subjects}
        revisions={revisions}
        mistakes={mistakes}
        exams={exams}
        compact
        onPracticeChapter={onPracticeChapter}
        onOpenRevisionsTab={onOpenRevisionsTab}
      />

      {/* Planner Command Header */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Daily & Weekly Study Planner
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Schedule subject tasks, track overdue work, and earn single-claim completion XP
            </p>
          </div>

          <button
            type="button"
            onClick={() => openCreateModal()}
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
                  onClick={() => setScope(item.id)}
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
                      setSelectedDate(e.target.value);
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                />
                {selectedDate !== todayIso ? (
                  <button
                    type="button"
                    onClick={() => setSelectedDate(todayIso)}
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
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === f.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {f.label}{" "}
                <span className="font-mono tabular-nums opacity-70">({f.count})</span>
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
              const dayTasks = tasks.filter((t) => t.plannedDate === dayIso);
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
                  onClick={() => setSelectedDate(dayIso)}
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
                    {dayTasks.length} {dayTasks.length === 1 ? "task" : "tasks"} ·{" "}
                    {dayTasks.reduce((s, t) => s + t.plannedMinutes, 0)}m
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Task List */}
      {filteredTasks.length === 0 ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-10 text-center space-y-3">
          <Calendar className="w-6 h-6 mx-auto text-slate-400" />
          <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            No study tasks scheduled for this view
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Add a planned study block for today or switch to All Dates to inspect every scheduled task.
          </p>
          <button
            type="button"
            onClick={() => openCreateModal()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
          >
            Add Study Task
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTasks.map((task) => {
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
                    {isCompleted ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : null}
                  </button>

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${theme.textClass}`}>
                        {subj.shortName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[220px]">{task.chapterTitle}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${priorityTextClass(task.priority)}`}>
                        {task.priority} Priority
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{task.plannedDate}</span>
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
                        {task.completionCriteria ? `Criteria: ${task.completionCriteria}` : ""}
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
                          onClick={() => void clearTaskCurriculumReviewFlag(task.id)}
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
                    onClick={() => openEditModal(task)}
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
      )}

      {/* Add / Edit Task Modal */}
      {modalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="task-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
        >
          <form
            noValidate
            onSubmit={handleSaveTask}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3
                id="task-modal-title"
                className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
              >
                {editingTask ? "Edit Study Task" : "Schedule Study Task"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close task dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Task Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Solve NCERT back exercises 1–12"
                autoFocus
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject
                </label>
                <select
                  value={subjectId}
                  onChange={(e) => handleSubjectSelect(e.target.value as SubjectId)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Chapter
                </label>
                <select
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {chapterId === "unavailable" ? (
                    <option value="unavailable">
                      Unavailable chapter · Historical reference
                    </option>
                  ) : null}
                  {subjectChapters.length === 0 ? (
                    <option value="">General Subject Study</option>
                  ) : (
                    subjectChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Planned Date
                </label>
                <input
                  type="date"
                  value={plannedDate}
                  onChange={(e) => setPlannedDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Duration (mins)
                </label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  step={5}
                  value={plannedMinutesInput}
                  onChange={(e) => setPlannedMinutesInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p} (+{calculateTaskCompletionXp(p)} XP)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Notes (optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Focus target or textbook page range"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>

            {formError ? (
              <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white active:scale-[0.98] transition-all"
              >
                {isSaving
                  ? "Saving..."
                  : editingTask
                    ? "Save Changes"
                    : "Add Task"}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
