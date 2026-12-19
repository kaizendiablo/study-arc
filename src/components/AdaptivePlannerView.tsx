import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Cpu,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import {
  approveScheduleRecommendationBlocks,
  createExamEvent,
  deleteExamEvent,
  dismissScheduleRecommendation,
  saveScheduleRecommendation,
} from "../db/studyArcDb";
import { generateAdaptiveSchedule } from "../planner/adaptivePlanner";
import {
  calculateAvailableStudyWindow,
  formatDurationLabel,
  formatTime12h,
  resolveEffectiveDailyAvailability,
  validateNoFixedCommitmentConflict,
} from "../planner/availabilityEngine";
import type {
  DailyAvailabilityRecord,
  ExamEventRecord,
  MistakeRecord,
  ProposedScheduleBlock,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import { getSubjectVisualTheme } from "../utils/subjectTheme";

export interface AvailabilityPlanSignal {
  key: number;
  availability: DailyAvailabilityRecord;
  rescheduleMode: boolean;
  rescheduleTrigger?: string;
}

interface AdaptivePlannerViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  tasks: StudyTaskRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  recommendations: ScheduleRecommendationRecord[];
  targetDate: string;
  dailyAvailabilityRecords: DailyAvailabilityRecord[];
  weeklyProfile: WeeklyAvailabilityProfileRecord;
  planRequestSignal?: AvailabilityPlanSignal | null;
}

export const AdaptivePlannerView: React.FC<AdaptivePlannerViewProps> = ({
  snapshot,
  subjects,
  tasks,
  revisions,
  mistakes,
  exams,
  recommendations,
  targetDate,
  dailyAvailabilityRecords,
  weeklyProfile,
  planRequestSignal,
}) => {
  const effectiveAvailability = useMemo(
    () =>
      resolveEffectiveDailyAvailability({
        dateIso: targetDate,
        weeklyProfile,
        dailyRecords: dailyAvailabilityRecords,
      }),
    [targetDate, weeklyProfile, dailyAvailabilityRecords]
  );

  const availSummary = useMemo(
    () => calculateAvailableStudyWindow(effectiveAvailability),
    [effectiveAvailability]
  );

  const [scope, setScope] = useState<"daily" | "weekly">("daily");
  const [availableMinutes, setAvailableMinutes] = useState<number>(
    availSummary.effectiveStudyBudgetMinutes ||
      snapshot.profile.dailyAvailableMinutes ||
      120
  );
  const [instructions, setInstructions] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [approveReplacePending, setApproveReplacePending] = useState(false);
  const lastSignalKeyRef = useRef<number | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAvailableMinutes(availSummary.effectiveStudyBudgetMinutes);
  }, [availSummary.effectiveStudyBudgetMinutes, targetDate]);

  // Exam creator state
  const [showExamForm, setShowExamForm] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [examSubject, setExamSubject] = useState<SubjectId | "all">("physics");
  const [examDate, setExamDate] = useState(snapshot.todayIso);

  const pendingRec = recommendations.find((r) => r.status === "pending_approval");
  const [selectedTempIds, setSelectedTempIds] = useState<Set<string>>(
    () => new Set()
  );
  const [editedMinutes, setEditedMinutes] = useState<Record<string, number>>({});

  const activeProposal = pendingRec;

  useEffect(() => {
    setApproveReplacePending(Boolean(activeProposal?.replacesPendingTasks));
  }, [activeProposal?.id, activeProposal?.replacesPendingTasks]);

  const conflictCount = useMemo(() => {
    if (!activeProposal) return 0;
    const dayBlocks = activeProposal.blocks.filter(
      (b) => b.plannedDate === targetDate
    );
    return validateNoFixedCommitmentConflict(
      dayBlocks,
      effectiveAvailability.commitments
    ).length;
  }, [activeProposal, effectiveAvailability.commitments, targetDate]);

  const isBlockSelected = (blk: ProposedScheduleBlock) => {
    if (selectedTempIds.size > 0) return selectedTempIds.has(blk.tempId);
    return blk.accepted !== false;
  };

  const handleGenerate = async (opts?: {
    overrideAvailability?: DailyAvailabilityRecord;
    rescheduleMode?: boolean;
    rescheduleTrigger?: string;
  }) => {
    if (isGenerating) return;
    setIsGenerating(true);
    setStatusBanner(null);

    try {
      const targetAvail = opts?.overrideAvailability ?? effectiveAvailability;
      const targetBudget = calculateAvailableStudyWindow(targetAvail).effectiveStudyBudgetMinutes;
      const effectiveDailyCap = opts?.overrideAvailability
        ? targetBudget
        : Math.min(availableMinutes, targetBudget);

      if (opts?.overrideAvailability) {
        setAvailableMinutes(targetBudget);
      }

      const { recommendation, aiError } = await generateAdaptiveSchedule({
        snapshot,
        tasks,
        revisions,
        mistakes,
        exams,
        scope,
        targetDate,
        dailyAvailableMinutes: effectiveDailyCap,
        instructions,
        availability: targetAvail,
        weeklyProfile,
        dailyAvailabilityRecords,
        rescheduleMode: opts?.rescheduleMode,
        rescheduleTrigger: opts?.rescheduleTrigger,
      });

      await saveScheduleRecommendation(recommendation);
      setSelectedTempIds(new Set(recommendation.blocks.map((b) => b.tempId)));
      setEditedMinutes({});
      setApproveReplacePending(Boolean(recommendation.replacesPendingTasks));

      if (recommendation.blocks.length === 0) {
        setStatusBanner(
          recommendation.dailyAvailableMinutes < 15
            ? "Usable study time after fixed commitments & buffers is under 15m. Adjust commitments or declare more free time."
            : opts?.rescheduleMode
              ? recommendation.unusedCapacityNote ||
                `Recalculated pending schedule for ${formatDurationLabel(recommendation.dailyAvailableMinutes)}, but no suitable study blocks were available to schedule.`
              : "Your confirmed schedule already uses this day's usable study budget. Use Reschedule Pending to recalculate or switch to Weekly Plan."
        );
      } else if (recommendation.engineMode === "ai_assisted") {
        setStatusBanner(
          `${opts?.rescheduleMode ? "Recalculated pending schedule" : "AI Adaptive Planner proposed"} ${recommendation.blocks.length} block(s) (${scope}, ${formatDurationLabel(recommendation.dailyAvailableMinutes)} budget, ${recommendation.availabilityMode ?? "normal"} mode). Review and approve below.`
        );
      } else {
        setStatusBanner(
          `${opts?.rescheduleMode ? "Recalculated pending schedule offline" : "Rule-Based Adaptive Planner proposed"} ${recommendation.blocks.length} block(s) (${scope}, ${formatDurationLabel(recommendation.dailyAvailableMinutes)} budget, ${recommendation.availabilityMode ?? "normal"} mode)${aiError ? ` — ${aiError}` : ""}. Review and approve below.`
        );
      }

      if (opts?.overrideAvailability || opts?.rescheduleMode) {
        window.setTimeout(() => {
          previewContainerRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
          });
        }, 50);
      }
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (!planRequestSignal || planRequestSignal.key === lastSignalKeyRef.current) {
      return;
    }
    lastSignalKeyRef.current = planRequestSignal.key;
    void handleGenerate({
      overrideAvailability: planRequestSignal.availability,
      rescheduleMode: planRequestSignal.rescheduleMode,
      rescheduleTrigger: planRequestSignal.rescheduleTrigger,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planRequestSignal]);

  const handleToggleBlock = (blk: ProposedScheduleBlock) => {
    if (!activeProposal) return;
    const baseSet =
      selectedTempIds.size > 0
        ? new Set(selectedTempIds)
        : new Set(
            activeProposal.blocks
              .filter((b) => b.accepted !== false)
              .map((b) => b.tempId)
          );
    if (baseSet.has(blk.tempId)) baseSet.delete(blk.tempId);
    else baseSet.add(blk.tempId);
    setSelectedTempIds(baseSet);
  };

  const handleApproveSelected = async () => {
    if (!activeProposal || isApplying) return;
    const accepted = activeProposal.blocks
      .filter((b) => isBlockSelected(b))
      .map((b) => ({
        ...b,
        plannedMinutes: editedMinutes[b.tempId] ?? b.plannedMinutes,
      }));

    if (accepted.length === 0) {
      setStatusBanner("Select at least one proposed block to add.");
      return;
    }

    const replaceIds =
      activeProposal.replacesPendingTasks &&
      approveReplacePending &&
      activeProposal.replaceCandidateTaskIds
        ? activeProposal.replaceCandidateTaskIds
        : undefined;

    setIsApplying(true);
    try {
      const created = await approveScheduleRecommendationBlocks({
        recommendationId: activeProposal.id,
        acceptedBlocks: accepted,
        source:
          activeProposal.engineMode === "ai_assisted"
            ? "ai_planner"
            : "rule_planner",
        replacePendingTaskIds: replaceIds,
      });
      setSelectedTempIds(new Set());
      setApproveReplacePending(false);
      setStatusBanner(
        replaceIds && replaceIds.length > 0
          ? `Replaced ${replaceIds.length} approved pending task(s) and applied ${created.length} rescheduled block(s). All completed tasks, XP & history were preserved.`
          : `Added ${created.length} approved study block(s) to your Planner without modifying existing tasks.`
      );
    } finally {
      setIsApplying(false);
    }
  };

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim()) return;
    await createExamEvent({
      title: examTitle.trim(),
      subjectId: examSubject,
      examDate,
    });
    setExamTitle("");
    setShowExamForm(false);
  };

  return (
    <div ref={previewContainerRef} className="space-y-6">
      {/* Adaptive Plan Generator */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                AI & Rule-Based Adaptive Academic Planner
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Builds non-destructive daily/weekly proposals grounded in mastery gaps, overdue catch-up, revisions, exams, and your daily time cap
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowExamForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            <span>Upcoming Exams ({exams.length})</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Scope
            </label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as "daily" | "weekly")}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="daily">Daily Plan</option>
              <option value="weekly">Weekly Plan</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Usable Cap (m)
            </label>
            <input
              type="number"
              min={0}
              max={480}
              step={15}
              value={availableMinutes}
              onChange={(e) =>
                setAvailableMinutes(
                  Math.max(
                    0,
                    Math.min(
                      availSummary.effectiveStudyBudgetMinutes || 480,
                      Number(e.target.value) || 0
                    )
                  )
                )
              }
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Preferences / Focus Note (optional)
            </label>
            <input
              type="text"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g., Prioritize Physics numericals and pending revisions"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="sm:col-span-3 flex justify-end">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => void handleGenerate()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white whitespace-nowrap"
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>
                {isGenerating ? "Generating..." : "Propose Adaptive Plan"}
              </span>
            </button>
          </div>
        </div>

        {/* Exam Events Drawer */}
        {showExamForm ? (
          <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <form
              onSubmit={handleCreateExam}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-medium mb-1">
                  Upcoming School Test / Pre-Board / Exam
                </label>
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder="e.g., Unit Test 2 — Electrostatics & Current"
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium mb-1">Subject</label>
                <select
                  value={examSubject}
                  onChange={(e) =>
                    setExamSubject(e.target.value as SubjectId | "all")
                  }
                  className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="all">All Subjects</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.shortName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium mb-1">Date</label>
                <input
                  type="date"
                  value={examDate}
                  onChange={(e) => setExamDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Exam</span>
                </button>
              </div>
            </form>

            {exams.length > 0 ? (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {exams.map((ex) => (
                  <div
                    key={ex.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {ex.title}
                      </span>{" "}
                      ·{" "}
                      <span className="font-mono text-slate-500">
                        {ex.examDate}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteExamEvent(ex.id)}
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {statusBanner ? (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
            {statusBanner}
          </div>
        ) : null}

        {/* Pending Approval Review Drawer */}
        {activeProposal && activeProposal.blocks.length > 0 ? (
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
                      <ShieldCheck className="w-3 h-3" />
                      0 fixed commitment conflicts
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
                  onClick={() => void handleGenerate({ rescheduleMode: Boolean(activeProposal.replacesPendingTasks) })}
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
                  onClick={() => void handleApproveSelected()}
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
                  onChange={(e) => setApproveReplacePending(e.target.checked)}
                  className="mt-0.5 rounded border-amber-500 text-amber-600 focus:ring-amber-500"
                />
                <span>
                  <span className="font-semibold">
                    Replace {activeProposal.replaceCandidateTaskIds.length} existing pending task(s) only
                  </span>{" "}
                  (preserves all completed tasks, earned XP, and historical overdue tasks). Leave unchecked to keep old pending tasks alongside these blocks.
                </span>
              </label>
            ) : null}

            {activeProposal.unscheduledPendingTasks &&
            activeProposal.unscheduledPendingTasks.length > 0 ? (
              <div className="p-3 rounded-xl bg-rose-500/8 border border-rose-500/30 text-xs text-rose-900 dark:text-rose-200 space-y-1.5">
                <div className="font-semibold">
                  Could not fit inside updated budget ({activeProposal.unscheduledPendingTasks.length} pending task(s)):
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {activeProposal.unscheduledPendingTasks.map((ut) => (
                    <li key={ut.taskId}>
                      <span className="font-medium">{ut.title}</span> ({ut.plannedMinutes}m · {ut.plannedDate})
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] opacity-85">
                  These pending tasks will not be silently discarded unless you approve replacing them above.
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
                        onClick={() => handleToggleBlock(blk)}
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          selected
                            ? "bg-sky-600 border-sky-600 text-white"
                            : "border-slate-300 dark:border-slate-600"
                        }`}
                      >
                        {selected ? <Check className="w-3 h-3 stroke-[2.5]" /> : null}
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
                                {formatTime12h(blk.startTime)}–{formatTime12h(blk.endTime)}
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
                          setEditedMinutes((prev) => ({
                            ...prev,
                            [blk.tempId]: Math.max(
                              10,
                              Math.min(180, Number(e.target.value) || blk.plannedMinutes)
                            ),
                          }))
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
        ) : null}
      </section>
    </div>
  );
};
