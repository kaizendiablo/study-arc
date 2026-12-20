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

describe("Dexie v1→v8 Migrations, Session Integrity & Backup Compatibility", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("migrates a legacy v1 database to v8 while preserving data and repairing dangling session refs", async () => {
    const dbName = createIsolatedDbName("migrate_v1_to_v8");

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

    // Open with StudyArcDatabase (v8) and initialize
    const upgraded = new StudyArcDatabase(dbName);
    createdDbs.push(upgraded);
    await initializeStudyDatabase(upgraded);

    expect(upgraded.verno).toBe(8);

    // Existing chapter note and progress XP preserved
    const ch = await upgraded.chapters.get("phy-legacy-1");
    expect(ch?.notes).toBe("Keep my legacy note");
    expect(ch?.progressPercent).toBe(50);

    const prog = await upgraded.progress.get("main");
    expect(prog?.xp).toBe(320);
    expect(prog?.schemaVersion).toBe(8);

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

  it("migrates a genuine v7 database to v8 without altering existing user data, XP, progression, availability, or curriculum", async () => {
    const dbName = createIsolatedDbName("migrate_v7_to_v8");
    const legacyV7 = new Dexie(dbName);
    legacyV7.version(7).stores({
      subjects: "&id, code, academicYear, order",
      chapters: "&id, subjectId, status, academicYear, order, canonicalKey, archived",
      missions: "&id, chapterId, subjectId, key, completed",
      studySessions: "&id, subjectId, chapterId, completedAt",
      progress: "&id",
      studyTasks: "&id, subjectId, chapterId, plannedDate, status, priority",
      revisionItems: "&id, subjectId, chapterId, nextDueDate, status",
      xpTransactions: "&id, &sourceKey, sourceType, createdAt",
      practiceLogs: "&id, subjectId, chapterId, recordedAt",
      studentProfile: "&id",
      progressionPolicy: "&id",
      academicProgressionHistory: "&id, toLevel, achievedAt",
      exams: "&id, subjectId, examDate, createdAt",
      chapterDependencies: "&id, chapterId, prerequisiteChapterId, verified, updatedAt",
      prerequisiteUnlocks: "&id, chapterId, prerequisiteChapterId, method, unlockedAt",
      questions: "&id, subjectId, chapterId, topic, category, difficulty, sourceType, bookmarked, createdAt",
      questionAttempts: "&id, questionId, subjectId, chapterId, assessmentId, isCorrect, attemptedAt",
      assessments: "&id, mode, subjectId, chapterId, targetLevel, prerequisiteChapterId, createdAt",
      assessmentResults: "&id, assessmentId, mode, subjectId, chapterId, targetLevel, passed, completedAt",
      mistakes: "&id, subjectId, chapterId, questionId, category, corrected, createdAt",
      scheduleRecommendations: "&id, status, createdAt",
      curriculumMeta: "&id",
      curriculumSources: "&sourceId, subjectId, status",
      curriculumPendingUpdates: "&id, subjectId, category, status, detectedAt",
      curriculumUpdateHistory: "&id, manifestVersion, changeId, subjectId, status, recordedAt",
      chapterIdMappings: "&id, subjectId, oldChapterId, newChapterId, canonicalKey, mappedAt",
      dailyAvailability: "&date, dayType, isOverride, updatedAt",
      weeklyAvailability: "&id",
    });
    await legacyV7.open();

    const now = "2026-12-18T10:00:00.000Z";
    await legacyV7.table("subjects").bulkPut(SUBJECTS);
    await legacyV7.table("chapters").put({
      id: "phy-v7-1",
      subjectId: "physics",
      unit: "Unit I",
      title: "Electrostatics",
      status: "Practised",
      progressPercent: 72,
      notes: "v7 chapter note",
      marksWeight: 8,
      keyTopics: ["Gauss Law"],
      isPlaceholder: false,
      originType: "official_cbse",
      academicYear: "CBSE 2026–27",
      order: 1,
      updatedAt: now,
    });
    await legacyV7.table("progress").put({
      id: "main",
      xp: 1450,
      streakDays: 9,
      longestStreakDays: 14,
      lastStudyDate: "2026-12-18",
      schemaVersion: 7,
      activities: [{ id: "a1", label: "Session", detail: "Physics", xp: 60, timestamp: now }],
      updatedAt: now,
    });
    await legacyV7.table("xpTransactions").put({
      id: "tx-v7-1",
      sourceKey: "session:v7-1",
      sourceType: "focus_session",
      amount: 60,
      label: "Physics Focus",
      detail: "60 mins",
      createdAt: now,
    });
    await legacyV7.table("academicProgressionHistory").put({
      id: "prog-v7-1",
      fromLevel: 1,
      toLevel: 2,
      toTitle: "APPRENTICE",
      syllabusCompletionPercent: 35,
      demonstratedMasteryPercent: 64,
      trigger: "milestone_reached",
      achievedAt: now,
    });
    await legacyV7.table("dailyAvailability").put({
      date: "2026-12-19",
      dayType: "weekend",
      totalFreeMinutes: 300,
      declaredStudyMinutes: 180,
      sleepMinutes: 480,
      bufferMinutes: 15,
      wakeTime: "07:00",
      sleepTime: "23:00",
      isOverride: true,
      commitments: [],
      clarifications: [],
      updatedAt: now,
    });
    await legacyV7.table("weeklyAvailability").put(createDefaultWeeklyAvailabilityProfile());
    await legacyV7.table("questions").put({
      id: "q-v7-pyq",
      subjectId: "physics",
      chapterId: "phy-v7-1",
      chapterTitle: "Electrostatics",
      topic: "Flux",
      category: "Short Answer",
      difficulty: "Board Level",
      marks: 3,
      prompt: "State Gauss's law.",
      correctAnswerText: "Net flux equals q/eps0.",
      markingScheme: ["Formula", "Explanation"],
      explanation: "Gauss law",
      conceptTags: ["Flux"],
      sourceType: "verified_pyq",
      sourceNote: "User-entered CBSE PYQ",
      pyqYearLabel: "CBSE 2024 Set-1",
      bookmarked: true,
      createdAt: now,
      updatedAt: now,
    });
    await legacyV7.table("assessments").put({
      id: "assess-v7-1",
      title: "v7 Practice",
      mode: "chapter_practice",
      subjectId: "physics",
      chapterId: "phy-v7-1",
      questionIds: ["q-v7-pyq"],
      passPercent: 60,
      status: "completed",
      createdAt: now,
      completedAt: now,
    });
    await legacyV7.table("assessmentResults").put({
      id: "res-v7-1",
      assessmentId: "assess-v7-1",
      mode: "chapter_practice",
      subjectId: "physics",
      chapterId: "phy-v7-1",
      totalQuestions: 1,
      correctCount: 1,
      marksAwarded: 3,
      maxMarks: 3,
      scorePercent: 100,
      passed: true,
      weakTopics: [],
      durationSeconds: 90,
      completedAt: now,
    });
    legacyV7.close();

    const upgraded = new StudyArcDatabase(dbName);
    createdDbs.push(upgraded);
    await upgraded.open();

    // Verify raw Dexie v7→v8 migration leaves all progress & records untouched
    expect(upgraded.verno).toBe(8);
    expect((await upgraded.progress.get("main"))?.xp).toBe(1450);
    expect((await upgraded.progress.get("main"))?.streakDays).toBe(9);
    expect((await upgraded.progress.get("main"))?.longestStreakDays).toBe(14);
    expect((await upgraded.progress.get("main"))?.schemaVersion).toBe(8);

    await initializeStudyDatabase(upgraded);

    expect((await upgraded.progress.get("main"))?.xp).toBe(1450);
    expect((await upgraded.progress.get("main"))?.longestStreakDays).toBe(14);
    expect((await upgraded.progress.get("main"))?.schemaVersion).toBe(8);
    expect(await upgraded.xpTransactions.count()).toBe(1);
    expect((await upgraded.academicProgressionHistory.get("prog-v7-1"))?.toTitle).toBe("APPRENTICE");
    expect((await upgraded.chapters.get("phy-v7-1"))?.notes).toBe("v7 chapter note");
    expect((await upgraded.dailyAvailability.get("2026-12-19"))?.declaredStudyMinutes).toBe(180);
    expect((await upgraded.questions.get("q-v7-pyq"))?.marks).toBe(3);
    expect((await upgraded.questions.get("q-v7-pyq"))?.bookmarked).toBe(true);
    expect((await upgraded.assessmentResults.get("res-v7-1"))?.scorePercent).toBe(100);
    expect(await upgraded.examBlueprints.count()).toBe(0);
    expect(await upgraded.examDrafts.count()).toBe(0);
    expect(await upgraded.pyqPapers.count()).toBe(0);
    expect(await upgraded.examNotices.count()).toBe(0);
  });

  it("validates backups across all versions v1–v8 and rejects invalid payloads", () => {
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
          schemaVersion: 8,
          activities: [],
          updatedAt: new Date().toISOString(),
        },
      },
    };

    for (const version of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const res = validateBackupPayload({ ...base, version });
      expect(res.valid, `Expected backup v${version} to be valid`).toBe(true);
    }

    expect(validateBackupPayload({ ...base, version: 0 }).valid).toBe(false);
    expect(validateBackupPayload({ ...base, version: 7.5 }).valid).toBe(false);
    expect(validateBackupPayload({ ...base, version: 9 }).valid).toBe(false);
    expect(validateBackupPayload({ ...base, version: 99 }).valid).toBe(false);
    expect(validateBackupPayload({ ...base, schema: "wrong-schema", version: 8 }).valid).toBe(false);
    expect(validateBackupPayload(null).valid).toBe(false);
    expect(
      validateBackupPayload({
        ...base,
        version: 8,
        data: { ...base.data, examDrafts: [{ assessmentId: "a1" }] },
      }).valid
    ).toBe(false);
    expect(
      validateBackupPayload({
        ...base,
        version: 8,
        data: { ...base.data, pyqPapers: [{ id: "p1", subjectId: "invalid", year: 2024 }] },
      }).valid
    ).toBe(false);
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

    await sourceDb.examBlueprints.put({
      id: "bp-1",
      kind: "weekly_test",
      title: "Week 1 Physics Test",
      subjectId: "physics",
      chapterIds: ["physics-slot-1"],
      totalMarks: 25,
      durationMinutes: 45,
      difficulty: "Medium",
      questionCount: 10,
      sourcePolicy: "mixed",
      status: "scheduled",
      scheduledDate: "2026-12-22",
      userDefined: true,
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
    });
    await sourceDb.examDrafts.put({
      assessmentId: "draft-assess-1",
      answers: { "loc-phy-1": { selectedOptionIndex: 1, timeSpentSeconds: 34 } },
      remainingSeconds: 1800,
      updatedAt: "2026-12-18T10:05:00.000Z",
    });
    await sourceDb.pyqPapers.put({
      id: "pyq-2024-phy-1",
      subjectId: "physics",
      year: 2024,
      academicYear: "2023-24",
      paperSet: "Set-1",
      title: "CBSE Class 12 Physics 2024 Set-1",
      sourceNote: "User-entered paper metadata",
      verificationStatus: "user_entered",
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
    });
    await sourceDb.examNotices.put({
      id: "notice-1",
      sourceId: "cbse_circulars_portal",
      title: "Sample Assessment Circular",
      url: "https://cbseacademic.nic.in/circulars.html",
      summary: "Official circular summary",
      publishedDate: "2026-12-10",
      relevance: "high",
      affectedSubjects: ["physics"],
      verificationStatus: "official_verified",
      isRead: true,
      dismissed: false,
      fetchedAt: "2026-12-18T10:00:00.000Z",
    });

    const exported = await exportBackupData(loadPreferences(), sourceDb);
    expect(exported.version).toBe(8);
    expect(validateBackupPayload(exported).valid).toBe(true);

    await importBackupData(exported, targetDb);

    expect((await targetDb.progress.get("main"))?.xp).toBe(777);
    expect((await targetDb.progress.get("main"))?.schemaVersion).toBe(8);
    const restoredSess = await targetDb.studySessions.get("sess-hist-1");
    expect(restoredSess?.chapterId).toBe(UNAVAILABLE_CHAPTER_ID);
    expect(restoredSess?.chapterReferenceStatus).toBe("unavailable");

    const restoredWeekly = await targetDb.weeklyAvailability.get("main");
    expect(restoredWeekly?.days[1].defaultStudyMinutes).toBe(165);
    const restoredDaily = await targetDb.dailyAvailability.get("2026-12-18");
    expect(restoredDaily?.declaredStudyMinutes).toBe(210);
    expect(restoredDaily?.isOverride).toBe(true);

    expect((await targetDb.examBlueprints.get("bp-1"))?.title).toBe("Week 1 Physics Test");
    expect((await targetDb.examDrafts.get("draft-assess-1"))?.remainingSeconds).toBe(1800);
    expect((await targetDb.pyqPapers.get("pyq-2024-phy-1"))?.year).toBe(2024);
    expect((await targetDb.examNotices.get("notice-1"))?.isRead).toBe(true);
  });

  it("imports a legacy v7 backup cleanly into a v8 database with empty v8 stores", async () => {
    const targetDb = await createInitializedTestDb();
    createdDbs.push(targetDb);

    const legacyBackup = {
      schema: "study-arc-backup" as const,
      version: 7,
      academicYear: "CBSE 2026–27",
      exportedAt: "2026-12-18T10:00:00.000Z",
      preferences: loadPreferences(),
      data: {
        subjects: SUBJECTS,
        chapters: [],
        missions: [],
        studySessions: [],
        progress: {
          id: "main" as const,
          xp: 555,
          streakDays: 4,
          longestStreakDays: 7,
          lastStudyDate: "2026-12-17",
          schemaVersion: 7,
          activities: [],
          updatedAt: "2026-12-18T10:00:00.000Z",
        },
        weeklyAvailability: createDefaultWeeklyAvailabilityProfile(),
      },
    };

    const validated = validateBackupPayload(legacyBackup);
    expect(validated.valid).toBe(true);
    if (!validated.valid) return;

    await importBackupData(validated.backup, targetDb);
    expect((await targetDb.progress.get("main"))?.xp).toBe(555);
    expect((await targetDb.progress.get("main"))?.schemaVersion).toBe(8);
    expect(await targetDb.examBlueprints.count()).toBe(0);
    expect(await targetDb.examDrafts.count()).toBe(0);
    expect(await targetDb.pyqPapers.count()).toBe(0);
    expect(await targetDb.examNotices.count()).toBe(0);
  });
});
