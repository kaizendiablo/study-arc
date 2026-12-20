import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import {
  approveScheduleRecommendationBlocks,
  saveScheduleRecommendation,
} from "../db/studyArcDb";
import { generateAdaptiveSchedule } from "../planner/adaptivePlanner";
import {
  calculateAvailableStudyWindow,
  formatDurationLabel,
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
  SubjectRecord,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import { RescheduleControls } from "./planner/RescheduleControls";
import { ScheduleRecommendationPreview } from "./planner/ScheduleRecommendationPreview";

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

  const activeProposal = recommendations.find(
    (r) => r.status === "pending_approval"
  );
  const [selectedTempIds, setSelectedTempIds] = useState<Set<string>>(
    () => new Set()
  );
  const [editedMinutes, setEditedMinutes] = useState<Record<string, number>>(
    {}
  );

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
      const targetBudget =
        calculateAvailableStudyWindow(targetAvail).effectiveStudyBudgetMinutes;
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
    if (
      !planRequestSignal ||
      planRequestSignal.key === lastSignalKeyRef.current
    ) {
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

  return (
    <div ref={previewContainerRef} className="space-y-6">
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4">
        <RescheduleControls
          scope={scope}
          availableMinutes={availableMinutes}
          maxAvailableMinutes={availSummary.effectiveStudyBudgetMinutes}
          instructions={instructions}
          isGenerating={isGenerating}
          exams={exams}
          subjects={subjects}
          defaultExamDate={snapshot.todayIso}
          onScopeChange={setScope}
          onAvailableMinutesChange={setAvailableMinutes}
          onInstructionsChange={setInstructions}
          onGenerate={() => void handleGenerate()}
        />

        {statusBanner ? (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
            {statusBanner}
          </div>
        ) : null}

        {activeProposal && activeProposal.blocks.length > 0 ? (
          <ScheduleRecommendationPreview
            activeProposal={activeProposal}
            subjects={subjects}
            conflictCount={conflictCount}
            isGenerating={isGenerating}
            isApplying={isApplying}
            approveReplacePending={approveReplacePending}
            editedMinutes={editedMinutes}
            isBlockSelected={isBlockSelected}
            onToggleBlock={handleToggleBlock}
            onEditMinutes={(tempId, minutes) =>
              setEditedMinutes((prev) => ({
                ...prev,
                [tempId]: minutes,
              }))
            }
            onToggleReplacePending={setApproveReplacePending}
            onRegenerate={() =>
              void handleGenerate({
                rescheduleMode: Boolean(activeProposal.replacesPendingTasks),
              })
            }
            onApprove={() => void handleApproveSelected()}
          />
        ) : null}
      </section>
    </div>
  );
};
