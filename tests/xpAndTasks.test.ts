import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  REWARD_RULES,
  calculateFocusSessionXp,
  calculateTaskCompletionXp,
  getPlayerLevelInfo,
} from "../src/utils/xpEngine";
import {
  StudyArcDatabase,
  createStudyTask,
  logStudySession,
  toggleStudyTaskComplete,
} from "../src/db/studyArcDb";
import { loadPreferences } from "../src/utils/gamification";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

describe("XP Engine & Reversible Planner Completion (P3 Regression)", () => {
  let testDb: StudyArcDatabase;

  beforeEach(async () => {
    testDb = await createInitializedTestDb();
  });

  afterEach(async () => {
    await destroyTestDb(testDb);
  });

  it("calculates focus session and task completion XP using configured reward rules", () => {
    expect(calculateTaskCompletionXp("Low")).toBe(REWARD_RULES.taskPriorityXp.Low);
    expect(calculateTaskCompletionXp("Medium")).toBe(REWARD_RULES.taskPriorityXp.Medium);
    expect(calculateTaskCompletionXp("High")).toBe(REWARD_RULES.taskPriorityXp.High);

    const pomodoro = calculateFocusSessionXp({
      minutes: 25,
      mode: "pomodoro",
    });
    expect(pomodoro).toBe(REWARD_RULES.focusPomodoro25Xp);

    const custom = calculateFocusSessionXp({
      minutes: 40,
      mode: "custom",
    });
    expect(custom).toBe(40 * REWARD_RULES.focusCustomXpPerMinute);

    const level1 = getPlayerLevelInfo(0);
    expect(level1.level).toBe(1);
    const higher = getPlayerLevelInfo(600);
    expect(higher.level).toBeGreaterThan(1);
  });

  it("awards exact XP on complete, reverses exact XP on uncheck, and re-awards cleanly", async () => {
    const ch = (await testDb.chapters.toArray())[0];
    const task = await createStudyTask(
      {
        title: "Solve NCERT Electrostatics 1–8",
        subjectId: ch.subjectId,
        chapterId: ch.id,
        plannedDate: "2026-12-18",
        plannedMinutes: 35,
        priority: "High",
      },
      testDb
    );

    const expectedReward = calculateTaskCompletionXp("High");

    // Complete -> award exact reward
    const r1 = await toggleStudyTaskComplete(task.id, testDb);
    expect(r1.task?.status).toBe("completed");
    expect(r1.xpDelta).toBe(expectedReward);
    expect((await testDb.progress.get("main"))?.xp).toBe(expectedReward);

    // Uncheck -> reverse exact reward
    const r2 = await toggleStudyTaskComplete(task.id, testDb);
    expect(r2.task?.status).toBe("pending");
    expect(r2.xpDelta).toBe(-expectedReward);
    expect((await testDb.progress.get("main"))?.xp).toBe(0);

    // Re-complete -> award again cleanly
    const r3 = await toggleStudyTaskComplete(task.id, testDb);
    expect(r3.task?.status).toBe("completed");
    expect(r3.xpDelta).toBe(expectedReward);
    expect((await testDb.progress.get("main"))?.xp).toBe(expectedReward);

    // Verify ledger records rewards and reversal with task IDs and unique tx IDs
    const txs = await testDb.xpTransactions.toArray();
    expect(txs.length).toBe(3);
    expect(new Set(txs.map((t) => t.id)).size).toBe(3);
    expect(new Set(txs.map((t) => t.sourceKey)).size).toBe(3);
    expect(txs.filter((t) => t.amount > 0).length).toBe(2);
    expect(txs.filter((t) => t.amount < 0).length).toBe(1);
    expect(txs.every((t) => t.detail?.includes(task.title) || t.sourceKey.includes(task.id))).toBe(true);
  });

  it("prevents duplicate rewards or reversals under rapid concurrent toggles", async () => {
    const ch = (await testDb.chapters.toArray())[0];
    const task = await createStudyTask(
      {
        title: "Rapid Click Test Task",
        subjectId: ch.subjectId,
        chapterId: ch.id,
        plannedDate: "2026-12-18",
        plannedMinutes: 25,
        priority: "Medium",
      },
      testDb
    );

    const expectedReward = calculateTaskCompletionXp("Medium");

    // Fire 6 concurrent toggles — Dexie transaction serializes them atomically
    await Promise.all([
      toggleStudyTaskComplete(task.id, testDb),
      toggleStudyTaskComplete(task.id, testDb),
      toggleStudyTaskComplete(task.id, testDb),
      toggleStudyTaskComplete(task.id, testDb),
      toggleStudyTaskComplete(task.id, testDb),
      toggleStudyTaskComplete(task.id, testDb),
    ]);

    const finalTask = await testDb.studyTasks.get(task.id);
    const prog = await testDb.progress.get("main");
    const txs = await testDb.xpTransactions.toArray();
    const sumTx = txs.reduce((s, t) => s + t.amount, 0);

    // Even number of serialized toggles -> back to pending, net XP exactly 0
    expect(finalTask?.status).toBe("pending");
    expect(prog?.xp).toBe(0);
    expect(sumTx).toBe(0);
    expect(txs.length).toBe(6);
  });

  it("never lets progress XP drop below zero during reversal", async () => {
    const ch = (await testDb.chapters.toArray())[0];
    const task = await createStudyTask(
      {
        title: "Non-Negative XP Guard",
        subjectId: ch.subjectId,
        chapterId: ch.id,
        plannedDate: "2026-12-18",
        plannedMinutes: 20,
        priority: "High",
      },
      testDb
    );

    await toggleStudyTaskComplete(task.id, testDb);
    // Simulate corrupted lower XP balance before reversal
    await testDb.progress.update("main", { xp: 5 });

    await toggleStudyTaskComplete(task.id, testDb);
    const prog = await testDb.progress.get("main");
    expect(prog?.xp).toBe(0);
  });

  it("prevents duplicate XP when logging the same focus sessionKey twice", async () => {
    const ch = (await testDb.chapters.toArray())[0];
    const prefs = loadPreferences();
    const sessionKey = "sess-idempotent-123";

    const s1 = await logStudySession(
      {
        subjectId: ch.subjectId,
        chapterId: ch.id,
        chapterTitle: ch.title,
        minutes: 25,
        plannedMinutes: 25,
        mode: "pomodoro",
        notes: "Focused block",
        sessionKey,
      },
      prefs,
      testDb
    );
    const xpAfterFirst = (await testDb.progress.get("main"))?.xp ?? 0;

    const s2 = await logStudySession(
      {
        subjectId: ch.subjectId,
        chapterId: ch.id,
        chapterTitle: ch.title,
        minutes: 25,
        plannedMinutes: 25,
        mode: "pomodoro",
        notes: "Duplicate retry",
        sessionKey,
      },
      prefs,
      testDb
    );
    const xpAfterSecond = (await testDb.progress.get("main"))?.xp ?? 0;

    expect(s2.id).toBe(s1.id);
    expect(xpAfterFirst).toBeGreaterThan(0);
    expect(xpAfterSecond).toBe(xpAfterFirst);
    expect((await testDb.studySessions.toArray()).length).toBe(1);
    expect((await testDb.xpTransactions.toArray()).length).toBe(1);
  });
});
