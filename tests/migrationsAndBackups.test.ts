import Dexie from "dexie";
import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  UNAVAILABLE_CHAPTER_ID,
  exportBackupData,
  importBackupData,
  initializeStudyDatabase,
  reconcileStudySessionsInDb,
  saveDailyAvailability,
  saveWeeklyAvailabilityProfile,
  validateBackupPayload,
} from "../src/db/studyArcDb";
import { createDefaultWeeklyAvailabilityProfile } from "../src/planner/availabilityEngine";
import { SUBJECTS } from "../src/data/curriculum";
import { loadPreferences } from "../src/utils/gamification";
import {
  createInitializedTestDb,
  createIsolatedDbName,
  destroyTestDb,
} from "./helpers/testDb";

describe("Dexie v1→v7 Migrations, Session Integrity & Backup Compatibility", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("migrates a legacy v1 database to v7 while preserving data and repairing dangling session refs", async () => {
    const dbName = createIsolatedDbName("migrate_v1_to_v7");

    // Create a genuine Dexie v1 database with legacy records including a dangling session
    const legacy = new Dexie(dbName);
    legacy.version(1).stores({
      subjects: "&id, code, order",
      chapters: "&id, subjectId, status, order",
      missions: "&id, chapterId, subjectId, key, completed",
      studySessions: "&id, subjectId, chapterId, completedAt",
      progress: "&id",
    });
    await legacy.open();
    await legacy.table("subjects").bulkPut(SUBJECTS.slice(0, 2));
    await legacy.table("chapters").put({
      id: "phy-legacy-1",
      subjectId: "physics",
      unit: "Unit 1",
      title: "Electrostatics",
      status: "Learning",
      progressPercent: 50,
      order: 1,
      notes: "Keep my legacy note",
      marksWeight: 8,
      keyTopics: ["Coulomb Law"],
    });
    await legacy.table("studySessions").put({
      id: "sess-dangling-1",
      subjectId: "physics",
      chapterId: "deleted-chapter-xyz",
      chapterTitle: "Removed Old Chapter",
      minutes: 40,
      xpEarned: 60,
      notes: "Historical session",
      completedAt: "2025-11-10T10:00:00.000Z",
    });
    await legacy.table("progress").put({
      id: "main",
      xp: 320,
      streakDays: 4,
      lastStudyDate: "2025-11-10",
      activities: [],
      updatedAt: "2025-11-10T10:00:00.000Z",
    });
    legacy.close();

    // Open with StudyArcDatabase (v7) and initialize
    const upgraded = new StudyArcDatabase(dbName);
    createdDbs.push(upgraded);
    await initializeStudyDatabase(upgraded);

    expect(upgraded.verno).toBe(7);

    // Existing chapter note and progress XP preserved
    const ch = await upgraded.chapters.get("phy-legacy-1");
    expect(ch?.notes).toBe("Keep my legacy note");
    expect(ch?.progressPercent).toBe(50);

    const prog = await upgraded.progress.get("main");
    expect(prog?.xp).toBe(320);
    expect(prog?.schemaVersion).toBe(7);

    // New v7 weekly availability profile seeded cleanly
    const weekly = await upgraded.weeklyAvailability.get("main");
    expect(weekly?.days.length).toBe(7);

    // Phase 2 DB integrity regression: dangling session preserved with explicit unavailable reference
    await reconcileStudySessionsInDb(upgraded);
    const sess = await upgraded.studySessions.get("sess-dangling-1");
    expect(sess).toBeDefined();
    expect(sess?.chapterId).toBe(UNAVAILABLE_CHAPTER_ID);
    expect(sess?.chapterReferenceStatus).toBe("unavailable");
    expect(sess?.minutes).toBe(40);
    expect(sess?.xpEarned).toBe(60);
  });

  it("validates backups across all versions v1–v7 and rejects invalid payloads", () => {
    const base = {
      schema: "study-arc-backup",
      academicYear: "CBSE 2026–27",
      exportedAt: new Date().toISOString(),
      preferences: loadPreferences(),
      data: {
        subjects: SUBJECTS,
        chapters: [],
        missions: [],
        studySessions: [],
        progress: {
          id: "main",
          xp: 120,
          streakDays: 2,
          longestStreakDays: 3,
          lastStudyDate: "2026-12-17",
          schemaVersion: 7,
          activities: [],
          updatedAt: new Date().toISOString(),
        },
      },
    };

    for (const version of [1, 2, 3, 4, 5, 6, 7]) {
      const res = validateBackupPayload({ ...base, version });
      expect(res.valid, `Expected backup v${version} to be valid`).toBe(true);
    }

    expect(validateBackupPayload({ ...base, version: 99 }).valid).toBe(false);
    expect(validateBackupPayload({ ...base, schema: "wrong-schema", version: 7 }).valid).toBe(false);
    expect(validateBackupPayload(null).valid).toBe(false);
  });

  it("round-trips export and import preserving XP, unavailable session refs, and v7 availability", async () => {
    const sourceDb = await createInitializedTestDb();
    const targetDb = await createInitializedTestDb();
    createdDbs.push(sourceDb, targetDb);

    await sourceDb.progress.update("main", { xp: 777, streakDays: 6 });
    await sourceDb.studySessions.put({
      id: "sess-hist-1",
      subjectId: "chemistry",
      chapterId: UNAVAILABLE_CHAPTER_ID,
      chapterTitle: "Old Deleted Chapter",
      chapterReferenceStatus: "unavailable",
      minutes: 30,
      xpEarned: 45,
      notes: "Preserved",
      completedAt: "2026-11-01T12:00:00.000Z",
    });

    const weekly = createDefaultWeeklyAvailabilityProfile();
    weekly.days[1].defaultStudyMinutes = 165;
    await saveWeeklyAvailabilityProfile(weekly, sourceDb);
    await saveDailyAvailability(
      {
        date: "2026-12-18",
        dayType: "holiday",
        totalFreeMinutes: 300,
        declaredStudyMinutes: 210,
        sleepMinutes: 480,
        bufferMinutes: 10,
        wakeTime: "07:30",
        sleepTime: "22:30",
        isOverride: true,
        commitments: [],
        clarifications: [],
        updatedAt: new Date().toISOString(),
      },
      sourceDb
    );

    const exported = await exportBackupData(loadPreferences(), sourceDb);
    expect(exported.version).toBe(7);
    expect(validateBackupPayload(exported).valid).toBe(true);

    await importBackupData(exported, targetDb);

    expect((await targetDb.progress.get("main"))?.xp).toBe(777);
    const restoredSess = await targetDb.studySessions.get("sess-hist-1");
    expect(restoredSess?.chapterId).toBe(UNAVAILABLE_CHAPTER_ID);
    expect(restoredSess?.chapterReferenceStatus).toBe("unavailable");

    const restoredWeekly = await targetDb.weeklyAvailability.get("main");
    expect(restoredWeekly?.days[1].defaultStudyMinutes).toBe(165);
    const restoredDaily = await targetDb.dailyAvailability.get("2026-12-18");
    expect(restoredDaily?.declaredStudyMinutes).toBe(210);
    expect(restoredDaily?.isOverride).toBe(true);
  });
});
