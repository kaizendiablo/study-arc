import React, { useMemo, useState } from "react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { usePlannerScopedData } from "../hooks/useScopedQueries";
import type {
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  RevisionItemRecord,
  StudyTaskRecord,
  SubjectRecord,
  TaskPriority,
} from "../types";
import { getTodayIso } from "../utils/gamification";
import { getLocalWeekRange } from "../utils/streakEngine";
import {
  AdaptivePlannerView,
  type AvailabilityPlanSignal,
} from "./AdaptivePlannerView";
import { AvailabilityManagerPanel } from "./AvailabilityManagerPanel";
import { DailyRevisionBlock } from "./DailyRevisionBlock";
import {
  PlannerCalendar,
  type PlanScope,
  type TaskFilter,
} from "./planner/PlannerCalendar";
import { TaskEditor } from "./planner/TaskEditor";
import { TaskList } from "./planner/TaskList";

interface PlannerViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  onStartFocusFromTask: (task: StudyTaskRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onOpenRevisionsTab: () => void;
}

export const PlannerView: React.FC<PlannerViewProps> = ({
  snapshot,
  subjects,
  chapters,
  revisions,
  mistakes,
  exams,
  onStartFocusFromTask,
  onPracticeChapter,
  onOpenRevisionsTab,
}) => {
  const {
    tasks,
    recommendations,
    dailyAvailabilityRecords,
    weeklyProfile,
  } = usePlannerScopedData();
  const todayIso = getTodayIso();
  const [scope, setScope] = useState<PlanScope>("daily");
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [statusFilter, setStatusFilter] = useState<TaskFilter>("all");
  const [planRequestSignal, setPlanRequestSignal] =
    useState<AvailabilityPlanSignal | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<StudyTaskRecord | null>(null);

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
        const order: Record<TaskPriority, number> = {
          High: 0,
          Medium: 1,
          Low: 2,
        };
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

  const openCreateModal = () => {
    setEditingTask(null);
    setModalOpen(true);
  };

  const openEditModal = (task: StudyTaskRecord) => {
    setEditingTask(task);
    setModalOpen(true);
  };

  const handleTaskSaved = (normalizedDate: string, isNew: boolean) => {
    if (scope === "daily" && normalizedDate !== selectedDate) {
      setSelectedDate(normalizedDate);
    } else if (
      scope === "weekly" &&
      (normalizedDate < weekRange.weekStartIso ||
        normalizedDate > weekRange.weekEndIso)
    ) {
      setSelectedDate(normalizedDate);
    }
    if (isNew && (statusFilter === "completed" || statusFilter === "overdue")) {
      setStatusFilter("all");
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

      <PlannerCalendar
        scope={scope}
        selectedDate={selectedDate}
        todayIso={todayIso}
        statusFilter={statusFilter}
        counts={counts}
        weekRange={weekRange}
        scopedTasks={scopedTasks}
        allTasks={tasks}
        onScopeChange={setScope}
        onDateChange={setSelectedDate}
        onStatusFilterChange={setStatusFilter}
        onOpenCreateModal={openCreateModal}
      />

      <TaskList
        tasks={filteredTasks}
        subjects={subjects}
        todayIso={todayIso}
        onStartFocusFromTask={onStartFocusFromTask}
        onEditTask={openEditModal}
        onOpenCreateModal={openCreateModal}
      />

      {modalOpen ? (
        <TaskEditor
          key={editingTask?.id ?? "new"}
          editingTask={editingTask}
          defaultDate={selectedDate}
          todayIso={todayIso}
          subjects={subjects}
          chapters={chapters}
          onClose={() => setModalOpen(false)}
          onSaved={handleTaskSaved}
        />
      ) : null}
    </div>
  );
};
