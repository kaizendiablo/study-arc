import type {
  DailyAvailabilityRecord,
  ExamEventRecord,
  MistakeRecord,
  ProposedScheduleBlock,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import { addDaysToIso, diffCalendarDays, getLocalWeekRange } from "../utils/streakEngine";
import { buildDailyRevisionBlock } from "./dailyRevisionEngine";
import {
  assignClockSlotsToBlocks,
  calculateAvailableStudyWindow,
  formatDurationLabel,
  formatTime12h,
  resolveEffectiveDailyAvailability,
  validateNoFixedCommitmentConflict,
  type AvailabilityBudgetSummary,
} from "./availabilityEngine";
import {
  buildSmartOverdueRebalanceProposals,
  deduplicateProposedBlocks,
  enforceDailyTimeBudget,
  getDayConfirmedMinutes,
} from "./scheduleOptimizer";

export interface AdaptivePlanRequest {
  snapshot: CentralAcademicSnapshot;
  tasks: StudyTaskRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  scope: "daily" | "weekly";
  targetDate: string;
  dailyAvailableMinutes: number;
  instructions?: string;
  // P5 Amendment: Availability & dynamic rescheduling context
  availability?: DailyAvailabilityRecord;
  weeklyProfile?: WeeklyAvailabilityProfileRecord;
  dailyAvailabilityRecords?: DailyAvailabilityRecord[];
  rescheduleMode?: boolean;
  rescheduleTrigger?: string;
}

function buildExamStrategyNote(
  mode: "low" | "normal" | "high",
  budgetMinutes: number,
  urgentRevisionCount: number,
  upcomingExamCount: number
): string {
  if (mode === "low") {
    return `Low-availability triage (${formatDurationLabel(budgetMinutes)}): prioritizing ${urgentRevisionCount > 0 ? "essential daily revision, " : ""}weak & high-weightage exam topics with smaller realistic question targets (2–4 Qs per block).`;
  }
  if (mode === "high") {
    return `High-availability window (${formatDurationLabel(budgetMinutes)}): balancing core revision & syllabus progress with extra timed practice and mock-test preparation without exceeding your declared study cap${upcomingExamCount > 0 ? ` (${upcomingExamCount} upcoming exam${upcomingExamCount === 1 ? "" : "s"} prioritized)` : ""}.`;
  }
  return `Balanced study window (${formatDurationLabel(budgetMinutes)}): combining revision retention, conceptual learning, practice questions, and recovery breaks${upcomingExamCount > 0 ? ` with ${upcomingExamCount} upcoming exam${upcomingExamCount === 1 ? "" : "s"} factored in` : ""}.`;
}

function computePriorityBoostForChapter(params: {
  chapterId: string;
  subjectId: string;
  snapshot: CentralAcademicSnapshot;
  preferredSet: Set<string>;
  exams: ExamEventRecord[];
  targetDate: string;
}): number {
  const { chapterId, subjectId, snapshot, preferredSet, exams, targetDate } = params;
  const ev = snapshot.masteryMap.get(chapterId);
  let boost = 0;

  if (preferredSet.has(subjectId)) boost += 6;

  // Curriculum importance (marks weight & internal importance)
  if (ev) {
    const ch = ev.chapter;
    if (ch.weightageVerified && ch.marksWeight > 0) {
      boost += Math.min(14, ch.marksWeight * 1.4);
    } else if (ch.marksWeight > 0) {
      boost += Math.min(8, ch.marksWeight * 0.8);
    }
    if (ch.internalImportance === "Core") boost += 7;
    else if (ch.internalImportance === "High") boost += 4;

    // Remaining syllabus boost for unstarted / partially completed chapters
    if (ch.progressPercent < 100) {
      boost += ch.progressPercent === 0 ? 3 : 5;
    }

    // Assessment / practice gap boost
    if (ev.totalQuestionsAttempted < 5) boost += 4;
    if (ev.assessmentCount === 0 && ev.totalQuestionsAttempted >= 3) boost += 5;

    // Prerequisite readiness boost (unlocked chapters slightly preferred for immediate action)
    const prereq = snapshot.prerequisiteMap.get(chapterId);
    if (prereq && !prereq.isLocked) boost += 2;
  }

  // Upcoming exam boost
  const nearExam = exams.find((ex) => {
    const days = diffCalendarDays(targetDate, ex.examDate);
    return (
      days >= 0 &&
      days <= 21 &&
      (ex.subjectId === "all" || ex.subjectId === subjectId)
    );
  });
  if (nearExam) {
    const daysLeft = diffCalendarDays(targetDate, nearExam.examDate);
    boost += daysLeft <= 7 ? 16 : 9;
  }

  return boost;
}

function resolveDayAvailabilitySummary(
  dayIso: string,
  req: AdaptivePlanRequest
): {
  record?: DailyAvailabilityRecord;
  summary?: AvailabilityBudgetSummary;
  budget: number;
} {
  if (req.availability && dayIso === req.targetDate) {
    const summary = calculateAvailableStudyWindow(req.availability);
    return {
      record: req.availability,
      summary,
      budget: summary.effectiveStudyBudgetMinutes,
    };
  }

  if (req.weeklyProfile || (req.dailyAvailabilityRecords && req.dailyAvailabilityRecords.length > 0)) {
    const record = resolveEffectiveDailyAvailability({
      dateIso: dayIso,
      weeklyProfile: req.weeklyProfile ?? null,
      dailyRecords: req.dailyAvailabilityRecords,
    });
    const summary = calculateAvailableStudyWindow(record);
    return {
      record,
      summary,
      budget: summary.effectiveStudyBudgetMinutes,
    };
  }

  const fallbackBudget = Math.max(0, Math.min(480, Math.round(req.dailyAvailableMinutes)));
  return { budget: fallbackBudget };
}

/**
 * Deterministic offline rule-based planner using the same central academic data.
 * Never requires internet connectivity; respects actual available study time,
 * fixed commitments + buffer time, exam strategy modes, and preserves completed/historical tasks.
 */
export function generateRuleBasedSchedule(
  req: AdaptivePlanRequest
): ScheduleRecommendationRecord {
  const { snapshot, tasks, revisions, mistakes, exams, scope, targetDate } = req;
  const now = new Date().toISOString();

  const dates =
    scope === "daily"
      ? [targetDate]
      : getLocalWeekRange(targetDate).days.filter((d) => d >= snapshot.todayIso);
  const activeDates = dates.length > 0 ? dates : [targetDate];

  // Resolve per-day availability summaries & budgets
  const dayAvailMap = new Map<
    string,
    { record?: DailyAvailabilityRecord; summary?: AvailabilityBudgetSummary; budget: number }
  >();
  for (const d of activeDates) {
    dayAvailMap.set(d, resolveDayAvailabilitySummary(d, req));
  }

  const primaryAvail = dayAvailMap.get(activeDates[0])!;
  const primaryBudget = primaryAvail.budget;
  const availabilityMode: "low" | "normal" | "high" =
    primaryAvail.summary?.availabilityMode ??
    (primaryBudget < 90 ? "low" : primaryBudget <= 180 ? "normal" : "high");

  // Previous schedule adherence ratio
  const recentTasks = tasks.filter(
    (t) =>
      diffCalendarDays(t.plannedDate, snapshot.todayIso) >= 0 &&
      diffCalendarDays(t.plannedDate, snapshot.todayIso) <= 14
  );
  const completedRecent = recentTasks.filter((t) => t.status === "completed").length;
  const adherenceRatio =
    recentTasks.length > 0 ? completedRecent / recentTasks.length : 1;
  const adherenceConservativeFactor =
    recentTasks.length >= 4 && adherenceRatio < 0.45 ? 0.9 : 1;

  // Dynamic rescheduling: identify ONLY pending tasks on active dates >= todayIso as replace candidates.
  // Completed tasks, their XP, and historical (< todayIso) tasks are NEVER eligible for replacement.
  const replaceCandidateTaskIds = req.rescheduleMode
    ? tasks
        .filter(
          (t) =>
            t.status === "pending" &&
            t.plannedDate >= snapshot.todayIso &&
            activeDates.includes(t.plannedDate)
        )
        .map((t) => t.id)
    : [];
  const replaceCandidateSet = new Set(replaceCandidateTaskIds);
  const retainedExistingTasks = req.rescheduleMode
    ? tasks.filter((t) => !replaceCandidateSet.has(t.id))
    : tasks;

  // Track historical overdue tasks (< todayIso) without deleting them
  const overdueTasks = tasks.filter(
    (t) => t.status === "pending" && t.plannedDate < snapshot.todayIso
  );

  // In low availability mode, skip non-critical overdue catch-up crowding if budget < 60m
  const allowOverdueRebalance = primaryBudget >= 45;
  const rebalancedOverdue = allowOverdueRebalance
    ? buildSmartOverdueRebalanceProposals({
        overdueTasks,
        allTasks: retainedExistingTasks,
        todayIso: snapshot.todayIso,
        dailyAvailableMinutes: Math.max(0, Math.round(primaryBudget)),
      })
    : [];

  const revisionBlock = buildDailyRevisionBlock({
    snapshot,
    revisions,
    mistakes,
    exams,
  });

  const upcomingExamsCount = exams.filter((ex) => {
    const days = diffCalendarDays(targetDate, ex.examDate);
    return days >= 0 && days <= 21;
  }).length;

  // Sort unlocked smart chapter recommendations using all 10 academic factors
  const preferredSet = new Set(snapshot.profile.preferredSubjects);
  const rankedRecs = [...snapshot.recommendations].sort((a, b) => {
    const aScore =
      a.urgencyScore +
      computePriorityBoostForChapter({
        chapterId: a.chapterId,
        subjectId: a.subjectId,
        snapshot,
        preferredSet,
        exams,
        targetDate,
      });
    const bScore =
      b.urgencyScore +
      computePriorityBoostForChapter({
        chapterId: b.chapterId,
        subjectId: b.subjectId,
        snapshot,
        preferredSet,
        exams,
        targetDate,
      });
    return bScore - aScore;
  });

  const rawBlocks: ProposedScheduleBlock[] = [];
  const dayUsed = new Map<string, number>();

  for (const d of activeDates) {
    dayUsed.set(d, getDayConfirmedMinutes(retainedExistingTasks, d));
  }

  // Only keep overdue rebalanced blocks that fit strictly inside their day's effective budget
  for (const rb of rebalancedOverdue) {
    const rbDayBudget = dayAvailMap.get(rb.plannedDate)?.budget ?? primaryBudget;
    const used = dayUsed.get(rb.plannedDate) ?? 0;
    const maxMins = availabilityMode === "low" ? Math.min(rb.plannedMinutes, 20) : rb.plannedMinutes;
    if (used + maxMins <= rbDayBudget && activeDates.includes(rb.plannedDate)) {
      const clampedMins = Math.max(15, maxMins);
      dayUsed.set(rb.plannedDate, used + clampedMins);
      rawBlocks.push({
        ...rb,
        plannedMinutes: clampedMins,
        recommendedQuestionCount:
          availabilityMode === "low"
            ? Math.min(rb.recommendedQuestionCount ?? 3, 3)
            : rb.recommendedQuestionCount,
      });
    }
  }

  // Priority 1: Essential Daily Revision (ALWAYS preserved even in low availability if >= 15m fits)
  const maxRevisionItems = availabilityMode === "low" ? 1 : 2;
  for (const revItem of revisionBlock.items.slice(0, maxRevisionItems)) {
    const targetDay = activeDates[0];
    const dayBudget = dayAvailMap.get(targetDay)?.budget ?? primaryBudget;
    const used = dayUsed.get(targetDay) ?? 0;
    const remaining = dayBudget - used;
    if (remaining < 15) continue;

    const plannedMins =
      availabilityMode === "low"
        ? Math.min(remaining, Math.min(revItem.recommendedMinutes, 25))
        : Math.min(remaining, revItem.recommendedMinutes);
    const qCount =
      availabilityMode === "low"
        ? Math.max(2, Math.min(revItem.recommendedQuestionCount, 3))
        : revItem.recommendedQuestionCount;
    const subj = getSubjectById(revItem.subjectId);

    dayUsed.set(targetDay, used + plannedMins);
    rawBlocks.push({
      tempId: `plan-rev-${revItem.chapter.id}-${targetDay}`,
      title: `Revise ${subj.shortName}: ${revItem.chapter.title}`,
      subjectId: revItem.subjectId,
      chapterId: revItem.chapter.id,
      chapterTitle: revItem.chapter.title,
      topic: revItem.topic,
      taskType: "Revision",
      plannedDate: targetDay,
      plannedMinutes: plannedMins,
      priority: "High",
      recommendedQuestionCount: qCount,
      difficulty: "Medium",
      isEssentialRevision: true,
      reason: `${revItem.selectionReason} Method: ${revItem.revisionMethod}.`,
      completionCriteria: `Complete essential revision review + ${qCount} recall checks.`,
      accepted: true,
    });
  }

  // Priority 2: Fill each day strictly within its own effective availability budget
  let recIdx = 0;
  for (const dayIso of activeDates) {
    const dayInfo = dayAvailMap.get(dayIso)!;
    const dayBudget = Math.max(
      0,
      Math.round(dayInfo.budget * (dayInfo.budget >= 90 ? adherenceConservativeFactor : 1))
    );
    const dayMode =
      dayInfo.summary?.availabilityMode ??
      (dayBudget < 90 ? "low" : dayBudget <= 180 ? "normal" : "high");
    const minBlock = dayMode === "low" ? 15 : 20;
    const maxStudyBlocksPerDay =
      dayMode === "low" ? 3 : dayMode === "high" ? 6 : dayBudget >= 150 ? 5 : 4;

    let used = dayUsed.get(dayIso) ?? 0;
    let consecutiveStudyMins = rawBlocks
      .filter((b) => b.plannedDate === dayIso && b.taskType !== "Break")
      .reduce((s, b) => s + b.plannedMinutes, 0);
    let blocksAddedForDay = rawBlocks.filter((b) => b.plannedDate === dayIso).length;
    let studyBlocksAddedForDay = rawBlocks.filter(
      (b) => b.plannedDate === dayIso && b.taskType !== "Break"
    ).length;
    let addedMockPrep = false;

    while (
      used + minBlock <= dayBudget &&
      studyBlocksAddedForDay < maxStudyBlocksPerDay &&
      rankedRecs.length > 0
    ) {
      // Insert recovery break after >= 50m focused study when budget permits
      if (consecutiveStudyMins >= 50 && used + 10 <= dayBudget) {
        const refRec = rankedRecs[recIdx % rankedRecs.length];
        rawBlocks.push({
          tempId: `plan-brk-${dayIso}-${blocksAddedForDay}`,
          title: "Recovery Break (Away from Desk)",
          subjectId: refRec.subjectId,
          chapterId: refRec.chapterId,
          chapterTitle: refRec.chapterTitle,
          topic: "Cognitive Recovery",
          taskType: "Break",
          plannedDate: dayIso,
          plannedMinutes: 10,
          priority: "Low",
          reason:
            "Short recovery interval after >= 50m focused study to maintain accuracy.",
          completionCriteria: "Rest eyes and hydrate before next focus block.",
          accepted: true,
        });
        used += 10;
        consecutiveStudyMins = 0;
        blocksAddedForDay += 1;
        continue;
      }

      const rec = rankedRecs[recIdx % rankedRecs.length];
      recIdx += 1;
      const prereq = snapshot.prerequisiteMap.get(rec.chapterId);
      const subj = getSubjectById(rec.subjectId);
      const ev = snapshot.masteryMap.get(rec.chapterId);
      const remainingBudget = dayBudget - used;

      // High-availability exam prep: add one dedicated timed mock-test/assessment block
      if (
        dayMode === "high" &&
        !addedMockPrep &&
        remainingBudget >= 40 &&
        blocksAddedForDay >= 2 &&
        !prereq?.isLocked
      ) {
        const mockMins = Math.min(remainingBudget, 45);
        addedMockPrep = true;
        rawBlocks.push({
          tempId: `plan-mock-${rec.chapterId}-${dayIso}-${blocksAddedForDay}`,
          title: `Mock Prep · ${subj.shortName}: ${rec.chapterTitle}`,
          subjectId: rec.subjectId,
          chapterId: rec.chapterId,
          chapterTitle: rec.chapterTitle,
          topic: rec.topicsRequiringAttention[0] ?? rec.chapterTitle,
          taskType: "Assessment",
          plannedDate: dayIso,
          plannedMinutes: mockMins,
          priority: upcomingExamsCount > 0 ? "High" : "Medium",
          recommendedQuestionCount: Math.min(10, Math.max(5, rec.recommendedQuestionCount + 2)),
          difficulty: "Board Level",
          isMockPrep: true,
          reason: `High-availability window allows focused timed mock-test preparation without exceeding your ${formatDurationLabel(dayInfo.budget)} study cap.`,
          completionCriteria: `Complete timed board-style set (${Math.min(10, Math.max(5, rec.recommendedQuestionCount + 2))} Qs) and log errors.`,
          accepted: true,
        });
        used += mockMins;
        consecutiveStudyMins += mockMins;
        blocksAddedForDay += 1;
        studyBlocksAddedForDay += 1;
        continue;
      }

      const desiredDuration =
        dayMode === "low"
          ? 25
          : dayMode === "high"
            ? rec.needsConceptualLearning
              ? 45
              : 40
            : rec.needsConceptualLearning
              ? 40
              : 35;
      const blockDuration = Math.min(remainingBudget, desiredDuration);
      if (blockDuration < minBlock) break;

      if (prereq?.isLocked) {
        const missing = prereq.missingRequirements[0];
        const prereqCh = missing?.prerequisiteChapter;
        const diagMins = Math.min(25, blockDuration);
        const diagQs = dayMode === "low" ? 3 : 4;
        rawBlocks.push({
          tempId: `plan-diag-${rec.chapterId}-${dayIso}-${blocksAddedForDay}`,
          title: `Prerequisite Diagnostic for ${rec.chapterTitle}`,
          subjectId: rec.subjectId,
          chapterId: prereqCh?.id ?? rec.chapterId,
          chapterTitle: prereqCh?.title ?? rec.chapterTitle,
          topic: missing?.dependency.requiredConcept ?? rec.topicsRequiringAttention[0] ?? "Prerequisite",
          taskType: "Assessment",
          plannedDate: dayIso,
          plannedMinutes: diagMins,
          priority: "High",
          recommendedQuestionCount: diagQs,
          difficulty: "Medium",
          reason: `${rec.chapterTitle} is currently locked. Pass the diagnostic on "${prereqCh?.title ?? "prerequisite"}" (${missing?.dependency.requiredConcept}) to unlock.`,
          completionCriteria: `Score >= ${missing?.dependency.minDiagnosticPercent ?? 60}% on diagnostic assessment.`,
          accepted: true,
        });
        used += diagMins;
        consecutiveStudyMins += diagMins;
        blocksAddedForDay += 1;
        studyBlocksAddedForDay += 1;
        continue;
      }

      const taskType = rec.needsConceptualLearning
        ? "Learning"
        : ev && ev.assessmentCount === 0 && ev.totalQuestionsAttempted >= 5
          ? "Assessment"
          : "Practice";

      const upcomingExam = exams.find(
        (ex) =>
          diffCalendarDays(dayIso, ex.examDate) >= 0 &&
          diffCalendarDays(dayIso, ex.examDate) <= 14 &&
          (ex.subjectId === "all" || ex.subjectId === rec.subjectId)
      );

      const qCount =
        taskType === "Learning"
          ? undefined
          : dayMode === "low"
            ? Math.max(2, Math.min(rec.recommendedQuestionCount, 4))
            : dayMode === "high"
              ? Math.min(10, rec.recommendedQuestionCount + 1)
              : rec.recommendedQuestionCount;

      const weightNote =
        ev?.chapter.weightageVerified && ev.chapter.marksWeight > 0
          ? ` High-priority weightage (${ev.chapter.marksWeight}m verified).`
          : ev?.chapter.internalImportance === "Core"
            ? " Core syllabus priority."
            : "";

      rawBlocks.push({
        tempId: `plan-${taskType.toLowerCase()}-${rec.chapterId}-${dayIso}-${blocksAddedForDay}`,
        title:
          taskType === "Learning"
            ? `Concept Study · ${subj.shortName}: ${rec.chapterTitle}`
            : taskType === "Assessment"
              ? `Timed Check · ${subj.shortName}: ${rec.chapterTitle}`
              : `Question Forge (${qCount} Qs) · ${rec.chapterTitle}`,
        subjectId: rec.subjectId,
        chapterId: rec.chapterId,
        chapterTitle: rec.chapterTitle,
        topic: rec.topicsRequiringAttention[0] ?? rec.chapterTitle,
        taskType,
        plannedDate: dayIso,
        plannedMinutes: blockDuration,
        priority: upcomingExam || rec.urgencyScore >= 75 ? "High" : "Medium",
        recommendedQuestionCount: qCount,
        difficulty: rec.recommendedDifficulty,
        reason: `${rec.reasons.join(" ")}${weightNote}`,
        completionCriteria:
          taskType === "Learning"
            ? `Read core concepts & log ${blockDuration}m focus session.`
            : `Attempt ${qCount} ${rec.recommendedDifficulty} ${rec.recommendedQuestionType} questions.`,
        accepted: true,
      });

      used += blockDuration;
      consecutiveStudyMins += blockDuration;
      blocksAddedForDay += 1;
      studyBlocksAddedForDay += 1;
    }
    dayUsed.set(dayIso, used);
  }

  // Deduplicate against retained tasks (in rescheduleMode, pending replace candidates are excluded)
  const deduped = deduplicateProposedBlocks(rawBlocks, retainedExistingTasks);

  // Enforce strict per-day effective budget cap (never exceeds declaredStudyMinutes or unblocked time)
  let budgeted: ProposedScheduleBlock[] = [];
  for (const dayIso of activeDates) {
    const dayBlocks = deduped.filter((b) => b.plannedDate === dayIso);
    const dayBudget = dayAvailMap.get(dayIso)?.budget ?? primaryBudget;
    const capped = enforceDailyTimeBudget({
      blocks: dayBlocks,
      existingTasks: retainedExistingTasks,
      dailyAvailableMinutes: dayBudget,
    });
    const dayInfo = dayAvailMap.get(dayIso);
    const slotted =
      dayInfo?.summary && dayInfo.summary.freeSlots.length > 0
        ? assignClockSlotsToBlocks({
            blocks: capped,
            targetDate: dayIso,
            freeSlots: dayInfo.summary.freeSlots,
            bufferMinutes: dayInfo.summary.bufferMinutes,
          })
        : capped;
    budgeted.push(...slotted);
  }

  // Build transparent blocked commitment summary & conflict check
  const blockedCommitmentSummary: string[] = [];
  const clarificationWarnings: string[] = [];
  if (primaryAvail.record && primaryAvail.summary) {
    for (const c of primaryAvail.record.commitments) {
      if (c.cancelled) continue;
      const timing =
        c.startTime && c.endTime
          ? `${formatTime12h(c.startTime)}–${formatTime12h(c.endTime)}`
          : c.durationMinutes
            ? `${formatDurationLabel(c.durationMinutes)} (untimed)`
            : "timing TBD";
      blockedCommitmentSummary.push(`${c.label} (${c.flexibility}, ${timing})`);
    }
    clarificationWarnings.push(...primaryAvail.summary.conflictWarnings);
    const conflicts = validateNoFixedCommitmentConflict(
      budgeted.filter((b) => b.plannedDate === activeDates[0]),
      primaryAvail.record.commitments
    );
    if (conflicts.length > 0) {
      clarificationWarnings.push(
        `Warning: ${conflicts.length} block(s) overlapped fixed commitments and were flagged.`
      );
    }
  }

  const examStrategyNote = buildExamStrategyNote(
    availabilityMode,
    primaryBudget,
    revisionBlock.overdueCount + revisionBlock.dueTodayCount,
    upcomingExamsCount
  );

  const adherenceSummary =
    overdueTasks.length > 0
      ? `Tracked ${overdueTasks.length} overdue task(s) without deleting history.`
      : recentTasks.length >= 4
        ? `Recent adherence: ${completedRecent}/${recentTasks.length} tasks (${Math.round(adherenceRatio * 100)}%).`
        : "Capacity allocated to highest-impact revision, syllabus, and exam priorities.";

  const candidateTasksForReschedule = req.rescheduleMode
    ? tasks.filter((t) => replaceCandidateSet.has(t.id))
    : [];

  // Track any existing pending tasks that are NOT covered by the rescheduled proposal
  // (e.g., when availability decreases from 3h to 2h), so nothing is silently discarded.
  const scheduledKeys = new Set(
    budgeted
      .filter((b) => b.taskType !== "Break")
      .map((b) => `${b.plannedDate}::${b.chapterId}::${b.title.trim().toLowerCase()}`)
  );
  const scheduledChaptersByDate = new Set(
    budgeted
      .filter((b) => b.taskType !== "Break")
      .map((b) => `${b.plannedDate}::${b.chapterId}`)
  );
  const totalProposedPrimaryMins = budgeted
    .filter((b) => b.plannedDate === activeDates[0])
    .reduce((sum, b) => sum + b.plannedMinutes, 0);
  const retainedPrimaryMins = getDayConfirmedMinutes(retainedExistingTasks, activeDates[0]);
  const unscheduledPendingTasks =
    candidateTasksForReschedule.length > 0
      ? candidateTasksForReschedule
          .filter((t) => {
            const exactKey = `${t.plannedDate}::${t.chapterId}::${t.title.trim().toLowerCase()}`;
            const chKey = `${t.plannedDate}::${t.chapterId}`;
            return !scheduledKeys.has(exactKey) && !scheduledChaptersByDate.has(chKey);
          })
          .map((t) => ({
            taskId: t.id,
            title: t.title,
            chapterTitle: t.chapterTitle,
            plannedDate: t.plannedDate,
            plannedMinutes: t.plannedMinutes,
          }))
      : [];

  const remainingUnusedPrimaryMins = Math.max(
    0,
    primaryBudget - (retainedPrimaryMins + totalProposedPrimaryMins)
  );
  const unusedCapacityNote =
    rankedRecs.length === 0 && remainingUnusedPrimaryMins >= 15
      ? `No additional suitable syllabus chapters or pending tasks were available to fill the remaining ${formatDurationLabel(remainingUnusedPrimaryMins)} of study time.`
      : remainingUnusedPrimaryMins >= 30 && budgeted.length > 0
        ? `${formatDurationLabel(remainingUnusedPrimaryMins)} remains open inside your ${formatDurationLabel(primaryBudget)} budget — no additional distinct blocks fit within today's limits.`
        : undefined;

  if (unscheduledPendingTasks.length > 0) {
    clarificationWarnings.push(
      `${unscheduledPendingTasks.length} existing pending task(s) could not fit in the updated ${formatDurationLabel(primaryBudget)} schedule and are listed below before approval.`
    );
  }
  if (unusedCapacityNote) {
    clarificationWarnings.push(unusedCapacityNote);
  }

  const rescheduleNote =
    req.rescheduleMode && replaceCandidateTaskIds.length > 0
      ? ` Dynamic reschedule ready: ${replaceCandidateTaskIds.length} pending task(s) queued for recalculation (${formatDurationLabel(totalProposedPrimaryMins)} proposed across ${budgeted.length} block(s); completed tasks, XP & history remain protected).`
      : "";

  const budgetNote = primaryAvail.summary
    ? `${formatDurationLabel(primaryBudget)} usable study budget (declared ${formatDurationLabel(primaryAvail.summary.declaredStudyMinutes)}, ${primaryAvail.summary.bufferMinutes}m buffers)`
    : `${primaryBudget}m/day time budget`;

  return {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scope,
    targetDate,
    dailyAvailableMinutes: primaryBudget,
    engineMode: "rule_based",
    summaryReason: `Rule-based adaptive schedule built for ${snapshot.progression.currentRule.title} using ${budgetNote}, ${revisionBlock.overdueCount + revisionBlock.dueTodayCount} urgent revision(s), and real mastery gaps. ${adherenceSummary}${rescheduleNote}${unusedCapacityNote ? ` ${unusedCapacityNote}` : ""}${req.instructions ? ` Student note: "${req.instructions.trim()}".` : ""}`,
    instructions: req.instructions?.trim() || undefined,
    blocks: budgeted,
    status: "pending_approval",
    availabilityDate: primaryAvail.record ? activeDates[0] : undefined,
    declaredStudyMinutes: primaryAvail.summary?.declaredStudyMinutes,
    effectiveFreeMinutes: primaryAvail.summary?.netUsableStudyMinutes,
    bufferMinutes: primaryAvail.summary?.bufferMinutes,
    availabilityMode,
    replacesPendingTasks: req.rescheduleMode && replaceCandidateTaskIds.length > 0,
    replaceCandidateTaskIds:
      req.rescheduleMode && replaceCandidateTaskIds.length > 0
        ? replaceCandidateTaskIds
        : undefined,
    unscheduledPendingTasks:
      unscheduledPendingTasks.length > 0 ? unscheduledPendingTasks : undefined,
    unusedCapacityNote,
    rescheduleTrigger: req.rescheduleTrigger,
    clarificationWarnings:
      clarificationWarnings.length > 0 ? clarificationWarnings : undefined,
    blockedCommitmentSummary:
      blockedCommitmentSummary.length > 0 ? blockedCommitmentSummary : undefined,
    examStrategyNote,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Generates an adaptive daily or weekly study schedule via server AI first,
 * enforcing availability budgets and zero fixed-commitment overlap,
 * falling back transparently to the offline rule-based planner if AI is unavailable.
 */
export async function generateAdaptiveSchedule(
  req: AdaptivePlanRequest
): Promise<{
  recommendation: ScheduleRecommendationRecord;
  aiError?: string;
}> {
  const { snapshot, tasks, revisions, exams, scope, targetDate } = req;
  const primaryAvail = resolveDayAvailabilitySummary(targetDate, req);
  const budget = primaryAvail.budget;
  const availabilityMode: "low" | "normal" | "high" =
    primaryAvail.summary?.availabilityMode ??
    (budget < 90 ? "low" : budget <= 180 ? "normal" : "high");

  const activeDates =
    scope === "daily"
      ? [targetDate]
      : getLocalWeekRange(targetDate).days.filter((d) => d >= snapshot.todayIso);
  const safeDates = activeDates.length > 0 ? activeDates : [targetDate];

  const replaceCandidateTaskIds = req.rescheduleMode
    ? tasks
        .filter(
          (t) =>
            t.status === "pending" &&
            t.plannedDate >= snapshot.todayIso &&
            safeDates.includes(t.plannedDate)
        )
        .map((t) => t.id)
    : [];
  const replaceSet = new Set(replaceCandidateTaskIds);
  const retainedTasks = req.rescheduleMode
    ? tasks.filter((t) => !replaceSet.has(t.id))
    : tasks;

  const overdueCount = tasks.filter(
    (t) => t.status === "pending" && t.plannedDate < snapshot.todayIso
  ).length;
  const completedCount = tasks.filter((t) => t.status === "completed").length;

  const examStrategyNote = buildExamStrategyNote(
    availabilityMode,
    budget,
    revisions.filter(
      (r) => r.status === "scheduled" && r.nextDueDate <= addDaysToIso(snapshot.todayIso, 1)
    ).length,
    exams.length
  );

  // If zero usable time today, skip AI network call and return deterministic explanation
  if (budget < 15) {
    return {
      recommendation: generateRuleBasedSchedule(req),
    };
  }

  try {
    const res = await fetch("/api/ai/planner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        targetDate,
        todayIso: snapshot.todayIso,
        dailyAvailableMinutes: budget,
        alreadyScheduledTodayMinutes: getDayConfirmedMinutes(retainedTasks, targetDate),
        academicLevel: `${snapshot.progression.currentLevel} (${snapshot.progression.currentRule.title})`,
        preferredSubjects: snapshot.profile.preferredSubjects,
        overdueCount,
        adherenceStats: {
          completedTasks: completedCount,
          pendingTasks: tasks.length - completedCount,
        },
        revisionsDueCount: revisions.filter(
          (r) => r.status === "scheduled" && r.nextDueDate <= addDaysToIso(snapshot.todayIso, 1)
        ).length,
        upcomingExams: exams.slice(0, 4).map((e) => ({
          title: e.title,
          subjectId: e.subjectId,
          examDate: e.examDate,
        })),
        topRecommendations: snapshot.recommendations.slice(0, 8).map((r) => {
          const ev = snapshot.masteryMap.get(r.chapterId);
          return {
            chapterId: r.chapterId,
            subjectId: r.subjectId,
            chapterTitle: r.chapterTitle,
            recommendedQuestionCount: r.recommendedQuestionCount,
            recommendedDifficulty: r.recommendedDifficulty,
            needsConceptualLearning: r.needsConceptualLearning,
            revisionDue: r.revisionDue,
            marksWeight: ev?.chapter.marksWeight ?? 0,
            weightageVerified: Boolean(ev?.chapter.weightageVerified),
            internalImportance: ev?.chapter.internalImportance ?? "Standard",
            progressPercent: ev?.chapter.progressPercent ?? 0,
            reasons: r.reasons,
          };
        }),
        commitments: primaryAvail.record?.commitments
          .filter((c) => !c.cancelled)
          .map((c) => ({
            label: c.label,
            category: c.category,
            flexibility: c.flexibility,
            startTime: c.startTime,
            endTime: c.endTime,
            durationMinutes: c.durationMinutes,
          })),
        freeSlots: primaryAvail.summary?.freeSlots.map((s) => ({
          startTime: s.startTime,
          endTime: s.endTime,
          durationMinutes: s.durationMinutes,
        })),
        bufferMinutes: primaryAvail.summary?.bufferMinutes ?? 15,
        availabilityMode,
        rescheduleMode: Boolean(req.rescheduleMode),
        rescheduleTrigger: req.rescheduleTrigger,
        examStrategyNote,
        instructions: req.instructions?.trim() || undefined,
      }),
    });

    const data = (await res.json()) as {
      summaryReason?: string;
      blocks?: Array<{
        title: string;
        subjectId: string;
        chapterId: string;
        topic: string;
        taskType: ProposedScheduleBlock["taskType"];
        plannedDate: string;
        plannedMinutes: number;
        priority: ProposedScheduleBlock["priority"];
        recommendedQuestionCount?: number;
        difficulty?: ProposedScheduleBlock["difficulty"];
        reason: string;
        completionCriteria: string;
      }>;
      error?: string;
    };

    if (!res.ok || !Array.isArray(data.blocks) || data.blocks.length === 0) {
      throw new Error(data.error || "AI Planner unavailable");
    }

    const chaptersById = new Map(
      snapshot.chapterList.map((ev) => [ev.chapter.id, ev.chapter])
    );

    const mappedBlocks: ProposedScheduleBlock[] = data.blocks
      .map((b, idx) => {
        const ch = chaptersById.get(b.chapterId);
        if (!ch) return null;
        return {
          tempId: `ai-plan-${Date.now()}-${idx}`,
          title: b.title.trim() || ch.title,
          subjectId: ch.subjectId,
          chapterId: ch.id,
          chapterTitle: ch.title,
          topic: b.topic?.trim() || ch.keyTopics[0] || ch.unit,
          taskType: b.taskType || "Practice",
          plannedDate: b.plannedDate || targetDate,
          plannedMinutes: Math.max(10, Math.min(120, Math.round(b.plannedMinutes || 30))),
          priority: b.priority || "Medium",
          recommendedQuestionCount: b.recommendedQuestionCount,
          difficulty: b.difficulty,
          reason: b.reason || "Recommended by AI Adaptive Planner.",
          completionCriteria:
            b.completionCriteria || "Complete planned study block.",
          accepted: true,
        } satisfies ProposedScheduleBlock;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const deduped = deduplicateProposedBlocks(mappedBlocks, retainedTasks);
    let safeBlocks: ProposedScheduleBlock[] = [];
    for (const dayIso of safeDates) {
      const dayInfo = resolveDayAvailabilitySummary(dayIso, req);
      const dayBlocks = enforceDailyTimeBudget({
        blocks: deduped.filter((b) => b.plannedDate === dayIso),
        existingTasks: retainedTasks,
        dailyAvailableMinutes: dayInfo.budget,
      });
      const slotted =
        dayInfo.summary && dayInfo.summary.freeSlots.length > 0
          ? assignClockSlotsToBlocks({
              blocks: dayBlocks,
              targetDate: dayIso,
              freeSlots: dayInfo.summary.freeSlots,
              bufferMinutes: dayInfo.summary.bufferMinutes,
            })
          : dayBlocks;
      safeBlocks.push(...slotted);
    }

    if (safeBlocks.length === 0) {
      throw new Error(
        "AI schedule did not match configured chapters or exceeded remaining daily capacity."
      );
    }

    const candidateTasksForReschedule = req.rescheduleMode
      ? tasks.filter((t) => replaceSet.has(t.id))
      : [];
    const scheduledKeys = new Set(
      safeBlocks
        .filter((b) => b.taskType !== "Break")
        .map((b) => `${b.plannedDate}::${b.chapterId}::${b.title.trim().toLowerCase()}`)
    );
    const scheduledChaptersByDate = new Set(
      safeBlocks
        .filter((b) => b.taskType !== "Break")
        .map((b) => `${b.plannedDate}::${b.chapterId}`)
    );
    const unscheduledPendingTasks =
      candidateTasksForReschedule.length > 0
        ? candidateTasksForReschedule
            .filter((t) => {
              const exactKey = `${t.plannedDate}::${t.chapterId}::${t.title.trim().toLowerCase()}`;
              const chKey = `${t.plannedDate}::${t.chapterId}`;
              return !scheduledKeys.has(exactKey) && !scheduledChaptersByDate.has(chKey);
            })
            .map((t) => ({
              taskId: t.id,
              title: t.title,
              chapterTitle: t.chapterTitle,
              plannedDate: t.plannedDate,
              plannedMinutes: t.plannedMinutes,
            }))
        : [];
    const totalProposedPrimaryMins = safeBlocks
      .filter((b) => b.plannedDate === safeDates[0])
      .reduce((sum, b) => sum + b.plannedMinutes, 0);
    const retainedPrimaryMins = getDayConfirmedMinutes(retainedTasks, safeDates[0]);
    const remainingUnusedPrimaryMins = Math.max(
      0,
      budget - (retainedPrimaryMins + totalProposedPrimaryMins)
    );
    const unusedCapacityNote =
      remainingUnusedPrimaryMins >= 30 && safeBlocks.length > 0
        ? `${formatDurationLabel(remainingUnusedPrimaryMins)} remains open inside your ${formatDurationLabel(budget)} budget — no additional distinct blocks were proposed within today's limits.`
        : undefined;
    const clarificationWarnings = [
      ...(primaryAvail.summary?.conflictWarnings ?? []),
      ...(unscheduledPendingTasks.length > 0
        ? [
            `${unscheduledPendingTasks.length} existing pending task(s) could not fit in the updated ${formatDurationLabel(budget)} schedule and are listed below before approval.`,
          ]
        : []),
      ...(unusedCapacityNote ? [unusedCapacityNote] : []),
    ];

    const blockedCommitmentSummary =
      primaryAvail.record?.commitments
        .filter((c) => !c.cancelled)
        .map(
          (c) =>
            `${c.label} (${c.flexibility}, ${c.startTime && c.endTime ? `${formatTime12h(c.startTime)}–${formatTime12h(c.endTime)}` : c.durationMinutes ? formatDurationLabel(c.durationMinutes) : "timing TBD"})`
        ) ?? [];

    const now = new Date().toISOString();
    return {
      recommendation: {
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scope,
        targetDate,
        dailyAvailableMinutes: budget,
        engineMode: "ai_assisted",
        summaryReason:
          (data.summaryReason ||
            "AI-generated adaptive schedule grounded in your real mastery, revisions, commitments, and daily capacity.") +
          (unusedCapacityNote ? ` ${unusedCapacityNote}` : ""),
        instructions: req.instructions?.trim() || undefined,
        blocks: safeBlocks,
        status: "pending_approval",
        availabilityDate: primaryAvail.record ? targetDate : undefined,
        declaredStudyMinutes: primaryAvail.summary?.declaredStudyMinutes,
        effectiveFreeMinutes: primaryAvail.summary?.netUsableStudyMinutes,
        bufferMinutes: primaryAvail.summary?.bufferMinutes,
        availabilityMode,
        replacesPendingTasks: req.rescheduleMode && replaceCandidateTaskIds.length > 0,
        replaceCandidateTaskIds:
          req.rescheduleMode && replaceCandidateTaskIds.length > 0
            ? replaceCandidateTaskIds
            : undefined,
        unscheduledPendingTasks:
          unscheduledPendingTasks.length > 0 ? unscheduledPendingTasks : undefined,
        unusedCapacityNote,
        rescheduleTrigger: req.rescheduleTrigger,
        clarificationWarnings:
          clarificationWarnings.length > 0 ? clarificationWarnings : undefined,
        blockedCommitmentSummary:
          blockedCommitmentSummary.length > 0 ? blockedCommitmentSummary : undefined,
        examStrategyNote,
        createdAt: now,
        updatedAt: now,
      },
    };
  } catch (err) {
    const fallback = generateRuleBasedSchedule(req);
    return {
      recommendation: fallback,
      aiError:
        err instanceof Error ? err.message : "AI planner unavailable; used offline rules.",
    };
  }
}
