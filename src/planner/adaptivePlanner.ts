import type {
  ExamEventRecord,
  MistakeRecord,
  ProposedScheduleBlock,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
} from "../types";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import { addDaysToIso, diffCalendarDays, getLocalWeekRange } from "../utils/streakEngine";
import { buildDailyRevisionBlock } from "./dailyRevisionEngine";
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
}

/**
 * Deterministic offline rule-based planner using the same central academic data.
 * Never requires internet connectivity; respects available study time and avoids overwriting confirmed tasks.
 */
export function generateRuleBasedSchedule(
  req: AdaptivePlanRequest
): ScheduleRecommendationRecord {
  const { snapshot, tasks, revisions, mistakes, exams, scope, targetDate } = req;
  const budget = Math.max(25, Math.min(480, Math.round(req.dailyAvailableMinutes)));
  const now = new Date().toISOString();

  const dates =
    scope === "daily"
      ? [targetDate]
      : getLocalWeekRange(targetDate).days.filter((d) => d >= snapshot.todayIso);
  const activeDates = dates.length > 0 ? dates : [targetDate];

  const overdueTasks = tasks.filter(
    (t) => t.status === "pending" && t.plannedDate < snapshot.todayIso
  );
  const rebalancedOverdue = buildSmartOverdueRebalanceProposals({
    overdueTasks,
    allTasks: tasks,
    todayIso: snapshot.todayIso,
    dailyAvailableMinutes: budget,
  });

  const revisionBlock = buildDailyRevisionBlock({
    snapshot,
    revisions,
    mistakes,
    exams,
  });

  // Sort unlocked smart chapter recommendations, honoring user's preferred subjects slightly
  const preferredSet = new Set(snapshot.profile.preferredSubjects);
  const rankedRecs = [...snapshot.recommendations].sort((a, b) => {
    const aScore = a.urgencyScore + (preferredSet.has(a.subjectId) ? 6 : 0);
    const bScore = b.urgencyScore + (preferredSet.has(b.subjectId) ? 6 : 0);
    return bScore - aScore;
  });

  const rawBlocks: ProposedScheduleBlock[] = [...rebalancedOverdue];

  // Track cumulative minutes per day including confirmed tasks + rebalanced overdue
  const dayUsed = new Map<string, number>();
  for (const d of activeDates) {
    dayUsed.set(d, getDayConfirmedMinutes(tasks, d));
  }
  for (const rb of rebalancedOverdue) {
    dayUsed.set(rb.plannedDate, (dayUsed.get(rb.plannedDate) ?? 0) + rb.plannedMinutes);
  }

  // Add Revision blocks on day 0 / early days first
  for (const revItem of revisionBlock.items.slice(0, 2)) {
    const targetDay = activeDates[0];
    const used = dayUsed.get(targetDay) ?? 0;
    if (used + revItem.recommendedMinutes > budget) continue;
    const subj = getSubjectById(revItem.subjectId);
    dayUsed.set(targetDay, used + revItem.recommendedMinutes);
    rawBlocks.push({
      tempId: `plan-rev-${revItem.chapter.id}-${targetDay}`,
      title: `Revise ${subj.shortName}: ${revItem.chapter.title}`,
      subjectId: revItem.subjectId,
      chapterId: revItem.chapter.id,
      chapterTitle: revItem.chapter.title,
      topic: revItem.topic,
      taskType: "Revision",
      plannedDate: targetDay,
      plannedMinutes: revItem.recommendedMinutes,
      priority: revItem.category === "overdue" ? "High" : "Medium",
      recommendedQuestionCount: revItem.recommendedQuestionCount,
      difficulty: "Medium",
      reason: `${revItem.selectionReason} Method: ${revItem.revisionMethod}.`,
      completionCriteria: `Complete revision review + ${revItem.recommendedQuestionCount} recall checks.`,
      accepted: true,
    });
  }

  // Fill remaining capacity per day with Learning / Practice / Assessment + Breaks
  let recIdx = 0;
  for (const dayIso of activeDates) {
    let used = dayUsed.get(dayIso) ?? 0;
    let consecutiveStudyMins = 0;
    let blocksAddedForDay = 0;

    while (used + 20 <= budget && blocksAddedForDay < 4 && rankedRecs.length > 0) {
      if (consecutiveStudyMins >= 50 && used + 10 <= budget) {
        const firstSubj = rankedRecs[recIdx % rankedRecs.length];
        rawBlocks.push({
          tempId: `plan-brk-${dayIso}-${blocksAddedForDay}`,
          title: "Recovery Break (Away from Desk)",
          subjectId: firstSubj.subjectId,
          chapterId: firstSubj.chapterId,
          chapterTitle: firstSubj.chapterTitle,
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

      const remainingBudget = budget - used;
      const blockDuration = Math.min(remainingBudget, rec.needsConceptualLearning ? 40 : 35);
      if (blockDuration < 20) break;

      if (prereq?.isLocked) {
        const missing = prereq.missingRequirements[0];
        const prereqCh = missing?.prerequisiteChapter;
        rawBlocks.push({
          tempId: `plan-diag-${rec.chapterId}-${dayIso}-${blocksAddedForDay}`,
          title: `Prerequisite Diagnostic for ${rec.chapterTitle}`,
          subjectId: rec.subjectId,
          chapterId: prereqCh?.id ?? rec.chapterId,
          chapterTitle: prereqCh?.title ?? rec.chapterTitle,
          topic: missing?.dependency.requiredConcept ?? rec.topicsRequiringAttention[0] ?? "Prerequisite",
          taskType: "Assessment",
          plannedDate: dayIso,
          plannedMinutes: Math.min(25, blockDuration),
          priority: "High",
          recommendedQuestionCount: 4,
          difficulty: "Medium",
          reason: `${rec.chapterTitle} is currently locked. Pass the diagnostic on "${prereqCh?.title ?? "prerequisite"}" (${missing?.dependency.requiredConcept}) to unlock.`,
          completionCriteria: `Score >= ${missing?.dependency.minDiagnosticPercent ?? 60}% on diagnostic assessment.`,
          accepted: true,
        });
        used += Math.min(25, blockDuration);
        consecutiveStudyMins += Math.min(25, blockDuration);
        blocksAddedForDay += 1;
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

      rawBlocks.push({
        tempId: `plan-${taskType.toLowerCase()}-${rec.chapterId}-${dayIso}-${blocksAddedForDay}`,
        title:
          taskType === "Learning"
            ? `Concept Study · ${subj.shortName}: ${rec.chapterTitle}`
            : taskType === "Assessment"
              ? `Timed Check · ${subj.shortName}: ${rec.chapterTitle}`
              : `Question Forge (${rec.recommendedQuestionCount} Qs) · ${rec.chapterTitle}`,
        subjectId: rec.subjectId,
        chapterId: rec.chapterId,
        chapterTitle: rec.chapterTitle,
        topic: rec.topicsRequiringAttention[0] ?? rec.chapterTitle,
        taskType,
        plannedDate: dayIso,
        plannedMinutes: blockDuration,
        priority: upcomingExam || rec.urgencyScore >= 75 ? "High" : "Medium",
        recommendedQuestionCount:
          taskType === "Learning" ? undefined : rec.recommendedQuestionCount,
        difficulty: rec.recommendedDifficulty,
        reason: rec.reasons.join(" "),
        completionCriteria:
          taskType === "Learning"
            ? `Read core concepts & log ${blockDuration}m focus session.`
            : `Attempt ${rec.recommendedQuestionCount} ${rec.recommendedDifficulty} ${rec.recommendedQuestionType} questions.`,
        accepted: true,
      });

      used += blockDuration;
      consecutiveStudyMins += blockDuration;
      blocksAddedForDay += 1;
    }
  }

  const deduped = deduplicateProposedBlocks(rawBlocks, tasks);
  const budgeted = enforceDailyTimeBudget({
    blocks: deduped,
    existingTasks: tasks,
    dailyAvailableMinutes: budget,
  });

  const adherenceSummary =
    overdueTasks.length > 0
      ? `Includes smart catch-up for ${Math.min(4, overdueTasks.length)} of ${overdueTasks.length} overdue task(s) without overloading a single day.`
      : "No overdue backlog; capacity allocated directly to highest-impact revision and practice priorities.";

  return {
    id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scope,
    targetDate,
    dailyAvailableMinutes: budget,
    engineMode: "rule_based",
    summaryReason: `Rule-based adaptive schedule built from your ${snapshot.progression.currentRule.title} academic state, ${budget}m/day time budget, ${revisionBlock.overdueCount + revisionBlock.dueTodayCount} urgent revision(s), and real mastery gaps. ${adherenceSummary}${req.instructions ? ` Student note considered: "${req.instructions.trim()}".` : ""}`,
    instructions: req.instructions?.trim() || undefined,
    blocks: budgeted,
    status: "pending_approval",
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Generates an adaptive daily or weekly study schedule via server AI first,
 * falling back transparently to the offline rule-based planner if AI is unavailable.
 */
export async function generateAdaptiveSchedule(
  req: AdaptivePlanRequest
): Promise<{
  recommendation: ScheduleRecommendationRecord;
  aiError?: string;
}> {
  const { snapshot, tasks, revisions, exams, scope, targetDate } = req;
  const budget = Math.max(25, Math.min(480, Math.round(req.dailyAvailableMinutes)));
  const overdueCount = tasks.filter(
    (t) => t.status === "pending" && t.plannedDate < snapshot.todayIso
  ).length;
  const completedCount = tasks.filter((t) => t.status === "completed").length;

  try {
    const res = await fetch("/api/ai/planner", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope,
        targetDate,
        todayIso: snapshot.todayIso,
        dailyAvailableMinutes: budget,
        alreadyScheduledTodayMinutes: getDayConfirmedMinutes(tasks, targetDate),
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
        topRecommendations: snapshot.recommendations.slice(0, 8).map((r) => ({
          chapterId: r.chapterId,
          subjectId: r.subjectId,
          chapterTitle: r.chapterTitle,
          recommendedQuestionCount: r.recommendedQuestionCount,
          recommendedDifficulty: r.recommendedDifficulty,
          needsConceptualLearning: r.needsConceptualLearning,
          revisionDue: r.revisionDue,
          reasons: r.reasons,
        })),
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

    const safeBlocks = enforceDailyTimeBudget({
      blocks: deduplicateProposedBlocks(mappedBlocks, tasks),
      existingTasks: tasks,
      dailyAvailableMinutes: budget,
    });

    if (safeBlocks.length === 0) {
      throw new Error(
        "AI schedule did not match configured chapters or exceeded remaining daily capacity."
      );
    }

    const now = new Date().toISOString();
    return {
      recommendation: {
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        scope,
        targetDate,
        dailyAvailableMinutes: budget,
        engineMode: "ai_assisted",
        summaryReason:
          data.summaryReason ||
          "AI-generated adaptive schedule grounded in your real mastery, revisions, and daily capacity.",
        instructions: req.instructions?.trim() || undefined,
        blocks: safeBlocks,
        status: "pending_approval",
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
