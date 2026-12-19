import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  approveScheduleRecommendationBlocks,
  dismissScheduleRecommendation,
  initializeStudyDatabase,
  saveDailyAvailability,
  saveScheduleRecommendation,
} from "../src/db/studyArcDb";
import { generateRuleBasedSchedule } from "../src/planner/adaptivePlanner";
import {
  createDefaultWeeklyAvailabilityProfile,
  resolveEffectiveDailyAvailability,
  validateNoFixedCommitmentConflict,
} from "../src/planner/availabilityEngine";
import { getTodayIso } from "../src/utils/gamification";
import {
  buildTestChapters,
  buildTestSnapshot,
  createInitializedTestDb,
  destroyTestDb,
} from "./helpers/testDb";
import type {
  DailyAvailabilityRecord,
  StudyTaskRecord,
} from "../src/types";

function makeAvailability(dateIso: string, studyMinutes: number): DailyAvailabilityRecord {
  return {
    date: dateIso,
    dayType: "school_day",
    totalFreeMinutes: Math.max(studyMinutes + 60, 240),
    declaredStudyMinutes: studyMinutes,
    sleepMinutes: 480,
    bufferMinutes: 15,
    wakeTime: "06:30",
    sleepTime: "22:30",
    isOverride: true,
    commitments: [
      {
        id: "school-fixed",
        label: "School Hours",
        category: "school",
        flexibility: "fixed",
        startTime: "08:00",
        endTime: "14:00",
        durationMinutes: 360,
        source: "override",
      },
    ],
    clarifications: [],
    updatedAt: new Date().toISOString(),
  };
}

describe("Reschedule Pending & Updated Availability Regression Suite", () => {
  let testDb: StudyArcDatabase;
  const TODAY = getTodayIso();

  beforeEach(async () => {
    testDb = await createInitializedTestDb();
  });

  afterEach(async () => {
    await destroyTestDb(testDb);
  });

  it("expands a 2-hour schedule to use the full 3-hour budget when availability increases and Reschedule Pending runs", async () => {
    const chapters = buildTestChapters();
    const snap = buildTestSnapshot({ todayIso: TODAY, chapters });

    // Step 1 & 2: Set 2h (120m) availability, generate and approve
    const avail2h = await saveDailyAvailability(makeAvailability(TODAY, 120), testDb);
    const plan2h = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 120,
      availability: avail2h,
    });
    const mins2h = plan2h.blocks.reduce((sum, b) => sum + b.plannedMinutes, 0);
    expect(mins2h).toBeGreaterThan(0);
    expect(mins2h).toBeLessThanOrEqual(120);

    await saveScheduleRecommendation(plan2h, testDb);
    const created2h = await approveScheduleRecommendationBlocks(
      {
        recommendationId: plan2h.id,
        acceptedBlocks: plan2h.blocks,
        source: "rule_planner",
      },
      testDb
    );
    expect(created2h.length).toBeGreaterThan(0);

    // Step 3 & 4: Increase availability to 3h (180m) and run Reschedule Pending
    const avail3h = await saveDailyAvailability(makeAvailability(TODAY, 180), testDb);
    const tasksAfter2h = await testDb.studyTasks.toArray();
    const plan3h = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: tasksAfter2h,
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 180,
      availability: avail3h,
      rescheduleMode: true,
      rescheduleTrigger: "manual_reschedule",
    });

    const mins3h = plan3h.blocks.reduce((sum, b) => sum + b.plannedMinutes, 0);
    expect(plan3h.dailyAvailableMinutes).toBe(180);
    expect(plan3h.replacesPendingTasks).toBe(true);
    expect(plan3h.replaceCandidateTaskIds).toEqual(created2h.map((t) => t.id));
    // Must actually use MORE time than the 2h schedule (breaks must NOT truncate at ~120-130m)
    expect(mins3h).toBeGreaterThan(mins2h);
    expect(mins3h).toBeLessThanOrEqual(180);
    // Fixed school commitment remains strictly conflict-free & recovery breaks are present
    expect(validateNoFixedCommitmentConflict(plan3h.blocks, avail3h.commitments)).toHaveLength(0);
    expect(plan3h.blocks.some((b) => b.taskType === "Break")).toBe(true);

    // Preview does not mutate tasks before explicit approval
    expect(await testDb.studyTasks.count()).toBe(created2h.length);

    // Explicit approval replaces old pending tasks with the 3h schedule without duplicates
    await saveScheduleRecommendation(plan3h, testDb);
    const created3h = await approveScheduleRecommendationBlocks(
      {
        recommendationId: plan3h.id,
        acceptedBlocks: plan3h.blocks,
        source: "rule_planner",
        replacePendingTaskIds: plan3h.replaceCandidateTaskIds,
      },
      testDb
    );

    const finalTasks = await testDb.studyTasks.toArray();
    const finalTotalMins = finalTasks.reduce((sum, t) => sum + t.plannedMinutes, 0);
    expect(finalTasks).toHaveLength(created3h.length);
    expect(finalTotalMins).toBe(mins3h);
    // Verify no duplicate (date + chapterId + title) pending tasks
    const keys = finalTasks.map(
      (t) => `${t.plannedDate}::${t.chapterId}::${t.title.trim().toLowerCase()}`
    );
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("rebalances 3h → 2h cleanly and lists pending tasks that could not fit without deleting completed tasks or XP", async () => {
    const chapters = buildTestChapters();
    const completedTask: StudyTaskRecord = {
      id: "done-keep-1",
      title: "Completed Morning Drill",
      subjectId: chapters[0].subjectId,
      chapterId: chapters[0].id,
      chapterTitle: chapters[0].title,
      chapterReferenceStatus: "linked",
      plannedDate: TODAY,
      plannedMinutes: 40,
      priority: "High",
      status: "completed",
      xpAwarded: true,
      xpAwardedAmount: 50,
      xpAwardTxId: "tx-done-1",
      notes: "",
      completedAt: new Date().toISOString(),
      createdAt: TODAY,
      updatedAt: TODAY,
    };
    await testDb.studyTasks.put(completedTask);
    await testDb.progress.update("main", { xp: 250 });
    await testDb.xpTransactions.put({
      id: "tx-done-1",
      sourceKey: "task:done-keep-1:award",
      sourceType: "task_completion",
      taskId: "done-keep-1",
      amount: 50,
      label: "Task Completed",
      detail: "Completed Morning Drill",
      createdAt: new Date().toISOString(),
    });

    // Existing pending tasks totaling 3h+ across distinct chapters
    const pendingTasks: StudyTaskRecord[] = [0, 1, 2, 3, 4].map((idx) => ({
      id: `pend-3h-${idx}`,
      title: `Pending Block ${idx + 1}`,
      subjectId: chapters[idx].subjectId,
      chapterId: chapters[idx].id,
      chapterTitle: chapters[idx].title,
      chapterReferenceStatus: "linked",
      plannedDate: TODAY,
      plannedMinutes: 40,
      priority: idx < 2 ? "High" : "Medium",
      status: "pending",
      notes: "",
      completedAt: null,
      createdAt: TODAY,
      updatedAt: TODAY,
    }));
    await testDb.studyTasks.bulkPut(pendingTasks);

    const allTasksBefore = await testDb.studyTasks.toArray();
    const avail2h = await saveDailyAvailability(makeAvailability(TODAY, 120), testDb);
    const snap = buildTestSnapshot({ todayIso: TODAY, chapters, tasks: allTasksBefore, xp: 250 });

    const reducedPlan = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: allTasksBefore,
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 120,
      availability: avail2h,
      rescheduleMode: true,
    });

    const reducedMins = reducedPlan.blocks.reduce((sum, b) => sum + b.plannedMinutes, 0);
    expect(reducedMins).toBeLessThanOrEqual(120);
    // Completed task is NEVER eligible for replacement
    expect(reducedPlan.replaceCandidateTaskIds).not.toContain("done-keep-1");
    expect(reducedPlan.replaceCandidateTaskIds).toHaveLength(5);
    // Unscheduled pending tasks must be explicitly surfaced (not silently discarded)
    expect(reducedPlan.unscheduledPendingTasks?.length ?? 0).toBeGreaterThan(0);

    // Approve the reduced schedule
    await saveScheduleRecommendation(reducedPlan, testDb);
    await approveScheduleRecommendationBlocks(
      {
        recommendationId: reducedPlan.id,
        acceptedBlocks: reducedPlan.blocks,
        source: "rule_planner",
        replacePendingTaskIds: reducedPlan.replaceCandidateTaskIds,
      },
      testDb
    );

    // Completed task, XP, and XP transaction history remain untouched
    expect(await testDb.studyTasks.get("done-keep-1")).toBeDefined();
    expect((await testDb.progress.get("main"))?.xp).toBe(250);
    expect(await testDb.xpTransactions.count()).toBe(1);
  });

  it("explains clearly when extra time cannot be filled because no suitable chapters exist", () => {
    const snap = buildTestSnapshot({ todayIso: TODAY, chapters: [] });
    const avail3h = makeAvailability(TODAY, 180);

    const plan = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 180,
      availability: avail3h,
      rescheduleMode: true,
    });

    expect(plan.blocks).toHaveLength(0);
    expect(plan.unusedCapacityNote).toBeDefined();
    expect(plan.unusedCapacityNote).toMatch(/No additional suitable/i);
  });

  it("supersedes prior pending recommendations on repeated reschedules and keeps approval/rejection idempotent", async () => {
    const snap = buildTestSnapshot({ todayIso: TODAY });
    const avail = makeAvailability(TODAY, 180);

    const rec1 = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 180,
      availability: avail,
      rescheduleMode: true,
    });
    const rec2 = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 180,
      availability: avail,
      rescheduleMode: true,
    });

    await saveScheduleRecommendation(rec1, testDb);
    await saveScheduleRecommendation(rec2, testDb);

    // Only ONE pending_approval recommendation may exist
    const pendingList = await testDb.scheduleRecommendations
      .where("status")
      .equals("pending_approval")
      .toArray();
    expect(pendingList).toHaveLength(1);
    expect(pendingList[0].id).toBe(rec2.id);
    expect((await testDb.scheduleRecommendations.get(rec1.id))?.status).toBe("dismissed");

    // Double-applying the same recommendation creates no duplicates
    const firstApply = await approveScheduleRecommendationBlocks(
      {
        recommendationId: rec2.id,
        acceptedBlocks: rec2.blocks,
        source: "rule_planner",
      },
      testDb
    );
    const secondApply = await approveScheduleRecommendationBlocks(
      {
        recommendationId: rec2.id,
        acceptedBlocks: rec2.blocks,
        source: "rule_planner",
      },
      testDb
    );
    expect(firstApply.length).toBeGreaterThan(0);
    expect(secondApply).toHaveLength(0);
    expect(await testDb.studyTasks.count()).toBe(firstApply.length);

    // Rejection (dismiss) leaves tasks untouched
    const rec3 = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: await testDb.studyTasks.toArray(),
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 180,
      availability: avail,
      rescheduleMode: true,
    });
    await saveScheduleRecommendation(rec3, testDb);
    await dismissScheduleRecommendation(rec3.id, testDb);
    expect((await testDb.scheduleRecommendations.get(rec3.id))?.status).toBe("dismissed");
    expect(await testDb.studyTasks.count()).toBe(firstApply.length);
  });

  it("persists updated 3-hour availability across simulated database reload", async () => {
    await saveDailyAvailability(makeAvailability(TODAY, 180), testDb);
    const dbName = testDb.name;
    testDb.close();

    const reloaded = new StudyArcDatabase(dbName);
    await initializeStudyDatabase(reloaded);
    try {
      const effective = resolveEffectiveDailyAvailability({
        dateIso: TODAY,
        weeklyProfile: await reloaded.weeklyAvailability.get("main") ?? createDefaultWeeklyAvailabilityProfile(),
        dailyRecords: await reloaded.dailyAvailability.toArray(),
      });
      expect(effective.declaredStudyMinutes).toBe(180);
      expect(effective.isOverride).toBe(true);
    } finally {
      reloaded.close();
      testDb = new StudyArcDatabase(dbName);
    }
  });
});
