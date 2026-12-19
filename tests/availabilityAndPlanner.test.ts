import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  calculateAvailableStudyWindow,
  createDefaultWeeklyAvailabilityProfile,
  parseNaturalLanguageAvailability,
  resolveEffectiveDailyAvailability,
  validateNoFixedCommitmentConflict,
} from "../src/planner/availabilityEngine";
import { generateRuleBasedSchedule } from "../src/planner/adaptivePlanner";
import { deduplicateProposedBlocks } from "../src/planner/scheduleOptimizer";
import {
  StudyArcDatabase,
  approveScheduleRecommendationBlocks,
  deleteDailyAvailabilityOverride,
  saveDailyAvailability,
  saveScheduleRecommendation,
  saveWeeklyAvailabilityProfile,
} from "../src/db/studyArcDb";
import type {
  DailyAvailabilityRecord,
  RevisionItemRecord,
  StudyTaskRecord,
} from "../src/types";
import {
  buildTestSnapshot,
  createInitializedTestDb,
  destroyTestDb,
} from "./helpers/testDb";

const TODAY = "2026-12-18"; // Friday
const SATURDAY = "2026-12-19";

describe("Availability Engine & Adaptive Scheduler (P5)", () => {
  let testDb: StudyArcDatabase;

  beforeEach(async () => {
    testDb = await createInitializedTestDb();
  });

  afterEach(async () => {
    await destroyTestDb(testDb);
  });

  it("extracts commitments, study cap, and clarifications from natural-language input", () => {
    const input =
      "I have school until 2 PM, need to help at the shop for two hours, have some personal work and can study for around three hours.";
    const parsed = parseNaturalLanguageAvailability(input, { wakeTime: "07:00" });

    expect(parsed.declaredStudyMinutes).toBe(180);
    expect(parsed.commitments.map((c) => c.category)).toEqual(
      expect.arrayContaining(["school", "shop", "personal_project"])
    );
    expect(parsed.commitments.find((c) => c.category === "school")?.endTime).toBe("14:00");
    expect(parsed.commitments.find((c) => c.category === "shop")?.durationMinutes).toBe(120);
    expect(parsed.clarifications.length).toBeGreaterThanOrEqual(2);
  });

  it("blocks fixed commitments with buffers and reports zero conflicts", () => {
    const avail: DailyAvailabilityRecord = {
      date: TODAY,
      dayType: "coaching_day",
      totalFreeMinutes: 240,
      declaredStudyMinutes: 150,
      sleepMinutes: 480,
      bufferMinutes: 15,
      wakeTime: "06:30",
      sleepTime: "22:30",
      isOverride: true,
      commitments: [
        {
          id: "school",
          label: "School",
          category: "school",
          flexibility: "fixed",
          startTime: "08:00",
          endTime: "14:00",
          durationMinutes: 360,
          source: "override",
        },
        {
          id: "coaching",
          label: "Coaching",
          category: "coaching",
          flexibility: "fixed",
          startTime: "16:30",
          endTime: "18:30",
          durationMinutes: 120,
          source: "override",
        },
      ],
      clarifications: [],
      updatedAt: new Date().toISOString(),
    };

    const summary = calculateAvailableStudyWindow(avail);
    for (const s of summary.freeSlots) {
      expect(s.startMin < 14 * 60 + 15 && s.endMin > 8 * 60 - 15).toBe(false);
      expect(s.startMin < 18 * 60 + 45 && s.endMin > 16 * 60 + 15).toBe(false);
    }

    const plan = generateRuleBasedSchedule({
      snapshot: buildTestSnapshot({ todayIso: TODAY }),
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 150,
      availability: avail,
    });

    expect(validateNoFixedCommitmentConflict(plan.blocks, avail.commitments)).toHaveLength(0);
    expect(plan.blocks.every((b) => Boolean(b.startTime && b.endTime))).toBe(true);
    expect(plan.blocks.some((b) => b.taskType === "Break")).toBe(true);
  });

  it("caps daily study schedule strictly when declared time exceeds unblocked clock time", () => {
    const tightDay: DailyAvailabilityRecord = {
      date: TODAY,
      dayType: "custom",
      totalFreeMinutes: 120,
      declaredStudyMinutes: 240,
      sleepMinutes: 480,
      bufferMinutes: 15,
      wakeTime: "08:00",
      sleepTime: "22:00",
      isOverride: true,
      commitments: [
        {
          id: "long-duty",
          label: "School + Shop",
          category: "shop",
          flexibility: "fixed",
          startTime: "08:00",
          endTime: "20:30",
          durationMinutes: 750,
          source: "override",
        },
      ],
      clarifications: [],
      updatedAt: new Date().toISOString(),
    };

    const summary = calculateAvailableStudyWindow(tightDay);
    expect(summary.effectiveStudyBudgetMinutes).toBe(75);
    expect(summary.availabilityMode).toBe("low");
    expect(summary.conflictWarnings.length).toBeGreaterThan(0);

    const plan = generateRuleBasedSchedule({
      snapshot: buildTestSnapshot({ todayIso: TODAY }),
      tasks: [],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 240,
      availability: tightDay,
    });

    const totalMinutes = plan.blocks.reduce((sum, b) => sum + b.plannedMinutes, 0);
    expect(totalMinutes).toBeLessThanOrEqual(75);
  });

  it("persists weekly profiles and temporary daily overrides without mutating recurring defaults", async () => {
    const weekly = createDefaultWeeklyAvailabilityProfile();
    await saveWeeklyAvailabilityProfile(weekly, testDb);

    const override: DailyAvailabilityRecord = {
      date: TODAY,
      dayType: "holiday",
      totalFreeMinutes: 300,
      declaredStudyMinutes: 240,
      sleepMinutes: 480,
      bufferMinutes: 10,
      wakeTime: "08:00",
      sleepTime: "23:00",
      isOverride: true,
      commitments: [],
      clarifications: [],
      updatedAt: new Date().toISOString(),
    };
    await saveDailyAvailability(override, testDb);

    const storedWeekly = await testDb.weeklyAvailability.get("main");
    const storedOverrides = await testDb.dailyAvailability.toArray();

    expect(
      resolveEffectiveDailyAvailability({
        dateIso: TODAY,
        weeklyProfile: storedWeekly,
        dailyRecords: storedOverrides,
      }).dayType
    ).toBe("holiday");

    expect(
      resolveEffectiveDailyAvailability({
        dateIso: SATURDAY,
        weeklyProfile: storedWeekly,
        dailyRecords: storedOverrides,
      }).dayType
    ).toBe("weekend");

    await deleteDailyAvailabilityOverride(TODAY, testDb);
    const reverted = resolveEffectiveDailyAvailability({
      dateIso: TODAY,
      weeklyProfile: await testDb.weeklyAvailability.get("main"),
      dailyRecords: await testDb.dailyAvailability.toArray(),
    });
    expect(reverted.dayType).toBe("school_day");
    expect(reverted.isOverride).toBe(false);
  });

  it("prioritizes essential revision in low mode and adds mock prep in high mode", () => {
    const baseSnap = buildTestSnapshot({ todayIso: TODAY });
    const ch0 = baseSnap.chapterList[0].chapter;
    const dueRevision: RevisionItemRecord = {
      id: "rev-due-1",
      subjectId: ch0.subjectId,
      chapterId: ch0.id,
      chapterTitle: ch0.title,
      chapterReferenceStatus: "linked",
      cycleIndex: 0,
      intervalDays: 1,
      nextDueDate: TODAY,
      lastCompletedDate: null,
      status: "scheduled",
      history: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const snap = buildTestSnapshot({ todayIso: TODAY, revisions: [dueRevision] });

    const lowPlan = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [dueRevision],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 60,
      availability: {
        date: TODAY,
        dayType: "custom",
        totalFreeMinutes: 70,
        declaredStudyMinutes: 60,
        sleepMinutes: 480,
        bufferMinutes: 10,
        wakeTime: "07:00",
        sleepTime: "22:00",
        isOverride: true,
        commitments: [],
        clarifications: [],
        updatedAt: new Date().toISOString(),
      },
    });
    expect(lowPlan.availabilityMode).toBe("low");
    expect(lowPlan.blocks.some((b) => b.isEssentialRevision)).toBe(true);
    expect(lowPlan.blocks.every((b) => (b.recommendedQuestionCount ?? 0) <= 4)).toBe(true);

    const highPlan = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [],
      revisions: [dueRevision],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: TODAY,
      dailyAvailableMinutes: 240,
      availability: {
        date: TODAY,
        dayType: "weekend",
        totalFreeMinutes: 300,
        declaredStudyMinutes: 240,
        sleepMinutes: 480,
        bufferMinutes: 10,
        wakeTime: "07:00",
        sleepTime: "22:00",
        isOverride: true,
        commitments: [],
        clarifications: [],
        updatedAt: new Date().toISOString(),
      },
    });
    expect(highPlan.availabilityMode).toBe("high");
    expect(highPlan.blocks.some((b) => b.isMockPrep)).toBe(true);
  });

  it("deduplicates pending tasks while ignoring completed ones and protects historical tasks on reschedule", async () => {
    const chapters = await testDb.chapters.toArray();
    const todayIso = new Date().toISOString().slice(0, 10);
    const ch = chapters[0];

    const histPending: StudyTaskRecord = {
      id: "hist-1",
      title: "Old Overdue Task",
      subjectId: ch.subjectId,
      chapterId: ch.id,
      chapterTitle: ch.title,
      chapterReferenceStatus: "linked",
      plannedDate: "2020-01-01",
      plannedMinutes: 30,
      priority: "High",
      status: "pending",
      notes: "",
      completedAt: null,
      createdAt: "2020-01-01",
      updatedAt: "2020-01-01",
    };
    const todayCompleted: StudyTaskRecord = {
      id: "done-1",
      title: "Completed Task",
      subjectId: ch.subjectId,
      chapterId: ch.id,
      chapterTitle: ch.title,
      chapterReferenceStatus: "linked",
      plannedDate: todayIso,
      plannedMinutes: 45,
      priority: "Medium",
      status: "completed",
      xpAwardedAmount: 50,
      notes: "",
      completedAt: new Date().toISOString(),
      createdAt: todayIso,
      updatedAt: todayIso,
    };
    const todayPending: StudyTaskRecord = {
      id: "pend-1",
      title: "Pending Today",
      subjectId: ch.subjectId,
      chapterId: ch.id,
      chapterTitle: ch.title,
      chapterReferenceStatus: "linked",
      plannedDate: todayIso,
      plannedMinutes: 60,
      priority: "Low",
      status: "pending",
      notes: "",
      completedAt: null,
      createdAt: todayIso,
      updatedAt: todayIso,
    };
    await testDb.studyTasks.bulkPut([histPending, todayCompleted, todayPending]);

    // Deduplication skips matching pending task but allows matching completed task title
    const deduped = deduplicateProposedBlocks(
      [
        {
          tempId: "b1",
          title: "Pending Today",
          subjectId: ch.subjectId,
          chapterId: ch.id,
          chapterTitle: ch.title,
          topic: "T",
          taskType: "Practice",
          plannedDate: todayIso,
          plannedMinutes: 30,
          priority: "Medium",
          reason: "R",
          completionCriteria: "C",
        },
        {
          tempId: "b2",
          title: "Completed Task",
          subjectId: ch.subjectId,
          chapterId: ch.id,
          chapterTitle: ch.title,
          topic: "T",
          taskType: "Practice",
          plannedDate: todayIso,
          plannedMinutes: 30,
          priority: "Medium",
          reason: "R",
          completionCriteria: "C",
        },
      ],
      [todayPending, todayCompleted]
    );
    expect(deduped.map((b) => b.tempId)).toEqual(["b2"]);

    // Even if someone passes hist-1 and done-1 into replacePendingTaskIds, DB strictly protects them
    const snap = buildTestSnapshot({ todayIso, tasks: [histPending, todayCompleted, todayPending] });
    const rec = generateRuleBasedSchedule({
      snapshot: snap,
      tasks: [histPending, todayCompleted, todayPending],
      revisions: [],
      mistakes: [],
      exams: [],
      scope: "daily",
      targetDate: todayIso,
      dailyAvailableMinutes: 120,
      rescheduleMode: true,
    });
    expect(rec.replaceCandidateTaskIds).toEqual(["pend-1"]);

    await saveScheduleRecommendation(rec, testDb);
    await approveScheduleRecommendationBlocks(
      {
        recommendationId: rec.id,
        acceptedBlocks: rec.blocks.slice(0, 1),
        source: "rule_planner",
        replacePendingTaskIds: ["hist-1", "done-1", "pend-1"],
      },
      testDb
    );

    expect(await testDb.studyTasks.get("hist-1")).toBeDefined();
    expect(await testDb.studyTasks.get("done-1")).toBeDefined();
    expect(await testDb.studyTasks.get("pend-1")).toBeUndefined();
  });

  it("detects unexpected changes and cancelled commitments offline", () => {
    const p1 = parseNaturalLanguageAvailability("Unexpected shop work for 2 hours today");
    expect(p1.rescheduleSignal).toBe("unexpected_work");

    const p2 = parseNaturalLanguageAvailability("Coaching cancelled today, so I have more free time");
    expect(p2.rescheduleSignal).toBe("cancelled_commitment");
    expect(p2.cancelledCategories).toContain("coaching");
  });
});
