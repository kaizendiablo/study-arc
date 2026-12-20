import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALL_STUDY_ARC_STORE_NAMES,
  CLEARED_USER_STORE_NAMES,
  StudyArcDatabase,
  exportBackupData,
  importBackupData,
  initializeStudyDatabase,
  resetDatabaseToCleanPlaceholders,
  validateBackupPayload,
} from "../src/db/studyArcDb";
import { SUBJECTS, buildPlaceholderChapters } from "../src/data/curriculum";
import { STARTER_LOCAL_QUESTIONS } from "../src/questions/questionRepository";
import {
  LEGACY_STORAGE_KEY,
  PREFS_STORAGE_KEY,
  getDefaultPreferences,
} from "../src/utils/gamification";
import {
  CUSTOM_MANIFEST_URL_KEY,
  DEFAULT_MANIFEST_PATH,
} from "../src/curriculum/manifestClient";
import { createDefaultWeeklyAvailabilityProfile } from "../src/planner/availabilityEngine";
import { createDefaultStudentProfile } from "../src/academic/academicProgression";
import {
  createInitializedTestDb,
  createIsolatedDbName,
  destroyTestDb,
} from "./helpers/testDb";
import type {
  AcademicProgressionHistoryRecord,
  AssessmentRecord,
  AssessmentResultRecord,
  ChapterDependencyRecord,
  ChapterIdMappingRecord,
  ChapterRecord,
  CurriculumChangeItem,
  CurriculumMetaRecord,
  CurriculumUpdateHistoryRecord,
  DailyAvailabilityRecord,
  ExamEventRecord,
  MistakeRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  QuestionAttemptRecord,
  QuestionRecord,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  SourceFetchState,
  StudySessionLog,
  StudyTaskRecord,
  XpTransactionRecord,
} from "../src/types";

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

async function populateAll28StoresWithUserData(
  targetDb: StudyArcDatabase,
  options?: { includeOfficialChapter?: boolean }
) {
  const now = "2026-12-18T12:00:00.000Z";
  const includeOfficial = options?.includeOfficialChapter ?? true;

  const officialChapter: ChapterRecord = {
    id: "cbse-phy-01-official",
    subjectId: "physics",
    unit: "Unit I: Electrostatics",
    title: "Electric Charges and Fields",
    status: "Practised",
    progressPercent: 75,
    notes: "Personal handwritten note about Gauss law",
    marksWeight: 8,
    keyTopics: ["Coulomb Law", "Gauss Law"],
    isPlaceholder: false,
    originType: "official_cbse",
    academicYear: "2026-27",
    order: 1,
    updatedAt: now,
  };

  const userChapter: ChapterRecord = {
    id: "ch-user-custom-1",
    subjectId: "physics",
    unit: "Custom Unit",
    title: "My Extra Problem Set",
    status: "Learning",
    progressPercent: 35,
    notes: "Custom user note",
    marksWeight: 0,
    keyTopics: ["Custom"],
    isPlaceholder: false,
    originType: "user_added",
    academicYear: "2026-27",
    order: 2,
    updatedAt: now,
  };

  const archivedChapter: ChapterRecord = {
    id: "ch-archived-old-1",
    subjectId: "physics",
    unit: "Old Unit",
    title: "Deprecated Official Chapter",
    status: "Mastered",
    progressPercent: 100,
    notes: "Old note",
    marksWeight: 5,
    keyTopics: ["Old"],
    isPlaceholder: false,
    originType: "official_cbse",
    archived: true,
    archivedAt: now,
    replacedByChapterId: officialChapter.id,
    academicYear: "2025-26",
    order: 3,
    updatedAt: now,
  };

  const activeChapterId = includeOfficial
    ? officialChapter.id
    : buildPlaceholderChapters()[0].id;

  if (includeOfficial) {
    await targetDb.chapters.bulkPut([
      officialChapter,
      userChapter,
      archivedChapter,
    ]);
  } else {
    await targetDb.chapters.put(userChapter);
  }

  // Completed mission
  await targetDb.missions.put({
    id: `${activeChapterId}:concepts`,
    chapterId: activeChapterId,
    subjectId: "physics",
    key: "concepts",
    label: "Concept Reading",
    xp: 25,
    completed: true,
    completedAt: now,
  });

  // Study session
  const session: StudySessionLog = {
    id: "sess-1",
    sessionKey: "key-sess-1",
    subjectId: "physics",
    chapterId: activeChapterId,
    chapterTitle: "Electric Charges and Fields",
    chapterRefStatus: "linked",
    minutes: 50,
    plannedMinutes: 50,
    mode: "deep",
    notes: "Focused session",
    xpEarned: 60,
    completedAt: now,
  };
  await targetDb.studySessions.put(session);

  // Progress with XP, streak, activities
  await targetDb.progress.put({
    id: "main",
    xp: 980,
    streakDays: 6,
    longestStreakDays: 12,
    lastStudyDate: "2026-12-18",
    schemaVersion: 8,
    activities: [
      {
        id: "act-1",
        label: "Completed Task",
        detail: "Solved Electrostatics PYQs",
        xp: 45,
        timestamp: now,
      },
    ],
    updatedAt: now,
  });

  // Study task
  const task: StudyTaskRecord = {
    id: "task-1",
    title: "Solve NCERT Exercises",
    subjectId: "physics",
    chapterId: activeChapterId,
    chapterTitle: "Electric Charges and Fields",
    plannedDate: "2026-12-18",
    plannedMinutes: 45,
    priority: "High",
    status: "completed",
    xpReward: 45,
    xpAwarded: true,
    xpAwardTxId: "tx-task-1",
    xpAwardedAmount: 45,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.studyTasks.put(task);

  // Revision item
  const revision: RevisionItemRecord = {
    id: "rev-1",
    subjectId: "physics",
    chapterId: activeChapterId,
    chapterTitle: "Electric Charges and Fields",
    stageIndex: 1,
    intervalDays: 3,
    dueDate: "2026-12-20",
    lastReviewedAt: now,
    completedCount: 1,
    notes: "Revise dipole field formula",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.revisionItems.put(revision);

  // XP transaction
  const tx: XpTransactionRecord = {
    id: "tx-task-1",
    sourceKey: "task:task-1:award",
    sourceType: "task_completion",
    taskId: "task-1",
    amount: 45,
    label: "Task Completed",
    detail: "Solve NCERT Exercises",
    createdAt: now,
  };
  await targetDb.xpTransactions.put(tx);

  // Practice log
  const practice: PracticeLogRecord = {
    id: "prac-1",
    subjectId: "physics",
    chapterId: activeChapterId,
    topic: "Gauss Law",
    questionsAttempted: 10,
    correctAnswers: 8,
    difficulty: "Board Level",
    recordedAt: now,
  };
  await targetDb.practiceLogs.put(practice);

  // Custom student profile
  await targetDb.studentProfile.put({
    ...createDefaultStudentProfile(240),
    name: "Aarav Custom",
    targetExamGoal: "98% CBSE Boards",
    avatarId: "apex-2",
    updatedAt: now,
  });

  // Custom progression policy
  const existingPolicy = await targetDb.progressionPolicy.get("default");
  if (existingPolicy) {
    await targetDb.progressionPolicy.put({
      ...existingPolicy,
      version: 99,
      updatedAt: now,
    });
  }

  // Progression history
  const progHistory: AcademicProgressionHistoryRecord = {
    id: "prog-hist-1",
    fromLevel: 1,
    toLevel: 2,
    toTitle: "APPRENTICE",
    syllabusCompletionPercent: 30,
    demonstratedMasteryPercent: 72,
    trigger: "level_assessment",
    achievedAt: now,
  };
  await targetDb.academicProgressionHistory.put(progHistory);

  // Exam event
  const exam: ExamEventRecord = {
    id: "exam-1",
    title: "Pre-Board Physics",
    subjectId: "physics",
    examDate: "2027-01-20",
    targetChapterIds: [activeChapterId],
    notes: "Full Unit I-III",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.exams.put(exam);

  // Custom chapter dependency
  const dep: ChapterDependencyRecord = {
    id: "dep-user-1",
    chapterId: userChapter.id,
    prerequisiteChapterId: activeChapterId,
    requiredConcept: "Vectors",
    strength: "required",
    minDiagnosticPercent: 70,
    reason: "User custom dependency",
    verified: false,
    sourceLabel: "Custom",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.chapterDependencies.put(dep);

  // Prerequisite unlock
  const unlock: PrerequisiteUnlockRecord = {
    id: "unlock-1",
    chapterId: userChapter.id,
    prerequisiteChapterId: activeChapterId,
    method: "manual_override",
    warningAcknowledged: true,
    unlockedAt: now,
  };
  await targetDb.prerequisiteUnlocks.put(unlock);

  // Bookmarked starter question + user-added question
  const starter = STARTER_LOCAL_QUESTIONS[0];
  await targetDb.questions.put({ ...starter, bookmarked: true });
  const customQuestion: QuestionRecord = {
    id: "q-user-custom-1",
    subjectId: "physics",
    chapterId: activeChapterId,
    chapterTitle: "Electric Charges and Fields",
    topic: "Gauss Law",
    category: "MCQ",
    difficulty: "Medium",
    marks: 1,
    prompt: "Custom test question?",
    options: ["A", "B", "C", "D"],
    correctOptionIndex: 0,
    correctAnswerText: "A",
    markingScheme: ["1 mark for A"],
    explanation: "Because A.",
    conceptTags: ["Gauss Law"],
    sourceType: "manual_local",
    sourceNote: "Student authored",
    bookmarked: true,
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.questions.put(customQuestion);

  // Question attempt
  const attempt: QuestionAttemptRecord = {
    id: "att-1",
    questionId: customQuestion.id,
    subjectId: "physics",
    chapterId: activeChapterId,
    topic: "Gauss Law",
    category: "MCQ",
    difficulty: "Medium",
    studentAnswer: "B",
    selectedOptionIndex: 1,
    isCorrect: false,
    marksAwarded: 0,
    maxMarks: 1,
    evaluation: {
      isCorrect: false,
      marksAwarded: 0,
      maxMarks: 1,
      expectedPoints: ["A"],
      missingConcepts: ["Flux"],
      calculationErrors: [],
      incorrectReasoning: ["Wrong option"],
      suggestedCorrection: "Select A",
      modelAnswer: "A",
      evaluationMode: "deterministic",
      confidenceLabel: "Exact",
    },
    timeSpentSeconds: 30,
    attemptedAt: now,
  };
  await targetDb.questionAttempts.put(attempt);

  // Assessment
  const assessment: AssessmentRecord = {
    id: "assess-1",
    title: "Unit I Diagnostic",
    mode: "diagnostic",
    subjectId: "physics",
    chapterId: activeChapterId,
    questionIds: [customQuestion.id],
    passPercent: 60,
    status: "completed",
    createdAt: now,
    completedAt: now,
  };
  await targetDb.assessments.put(assessment);

  // Assessment result
  const result: AssessmentResultRecord = {
    id: "res-1",
    assessmentId: assessment.id,
    mode: "diagnostic",
    subjectId: "physics",
    chapterId: activeChapterId,
    totalQuestions: 1,
    correctCount: 0,
    marksAwarded: 0,
    maxMarks: 1,
    scorePercent: 0,
    passed: false,
    weakTopics: ["Gauss Law"],
    durationSeconds: 30,
    completedAt: now,
  };
  await targetDb.assessmentResults.put(result);

  // Mistake
  const mistake: MistakeRecord = {
    id: "mistake-1",
    subjectId: "physics",
    chapterId: activeChapterId,
    chapterTitle: "Electric Charges and Fields",
    topic: "Gauss Law",
    questionId: customQuestion.id,
    questionPrompt: customQuestion.prompt,
    attemptId: attempt.id,
    category: "Conceptual error",
    studentAnswer: "B",
    correctAnswerOrExplanation: "A",
    corrected: false,
    correctedAt: null,
    createdAt: now,
  };
  await targetDb.mistakes.put(mistake);

  // Schedule recommendation
  const rec: ScheduleRecommendationRecord = {
    id: "rec-1",
    scope: "daily",
    targetDate: "2026-12-18",
    dailyAvailableMinutes: 180,
    engineMode: "rule_based",
    summaryReason: "Exam prep focus",
    blocks: [],
    status: "pending_approval",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.scheduleRecommendations.put(rec);

  // Curriculum meta & sources
  const meta: CurriculumMetaRecord = {
    id: "main",
    localCurriculumVersion: "2026.2",
    latestAvailableVersion: "2026.2",
    academicYear: "2026-27",
    connectionStatus: "connected",
    lastCheckedAt: now,
    lastSuccessfulSyncAt: now,
    nextScheduledCheckAt: "2026-12-25T12:00:00.000Z",
    lastError: "Previous transient timeout",
    lastManifestUrl: "https://example.com/custom-manifest.json",
    lastManifestChecksum: "abc123",
    lastManifestEtag: 'W/"etag-123"',
  };
  await targetDb.curriculumMeta.put(meta);

  const source: SourceFetchState = {
    sourceId: "src-cbse-phy",
    name: "Physics 042 PDF",
    url: "https://cbseacademic.nic.in/web_material/CurriculumMain27/SrSec/Physics_SrSec_2026-27.pdf",
    sourceType: "subject_syllabus_pdf",
    subjectId: "physics",
    subjectCode: "042",
    status: "verified",
    httpStatus: 200,
    checkedAt: now,
    lastSuccessAt: now,
    errorMessage: undefined,
  };
  await targetDb.curriculumSources.put(source);

  // Curriculum pending update
  const pendingUpdate: CurriculumChangeItem = {
    id: "pending-1",
    subjectId: "physics",
    subjectCode: "042",
    changeType: "topics_changed",
    category: "B",
    status: "awaiting_approval",
    affectedChapterTitle: "Electric Charges and Fields",
    oldValue: "Old topic",
    newValue: "New topic",
    sourceUrl: source.url,
    sourceDocumentName: "Physics 042",
    sourceDocumentHash: "hash-1",
    pageReference: "p.2",
    confidenceLevel: 0.9,
    confidenceLabel: "High",
    explanation: "Review change",
    detectedAt: now,
  };
  await targetDb.curriculumPendingUpdates.put(pendingUpdate);

  // Curriculum update history
  const updateHist: CurriculumUpdateHistoryRecord = {
    id: "upd-hist-1",
    manifestVersion: "2026.2",
    changeId: "chg-1",
    subjectId: "physics",
    changeType: "new_chapter",
    category: "A",
    status: "applied",
    summary: "Added Electric Charges",
    oldValue: "",
    newValue: "Electric Charges and Fields",
    sourceUrl: source.url,
    pageReference: "p.1",
    recordedAt: now,
  };
  await targetDb.curriculumUpdateHistory.put(updateHist);

  // Chapter ID mapping
  const mapping: ChapterIdMappingRecord = {
    id: "map-1",
    subjectId: "physics",
    oldChapterId: archivedChapter.id,
    oldTitle: archivedChapter.title,
    newChapterId: activeChapterId,
    newTitle: "Electric Charges and Fields",
    canonicalKey: "physics:electrostatics:1",
    mappedAt: now,
  };
  await targetDb.chapterIdMappings.put(mapping);

  // Daily availability override
  const dailyAvail: DailyAvailabilityRecord = {
    date: "2026-12-18",
    dayType: "holiday",
    totalFreeMinutes: 300,
    declaredStudyMinutes: 240,
    sleepMinutes: 480,
    bufferMinutes: 30,
    wakeTime: "07:00",
    sleepTime: "23:00",
    isOverride: true,
    rawPrompt: "Holiday today, 4 hours study",
    commitments: [
      {
        id: "comm-1",
        label: "Shop help",
        category: "shop",
        flexibility: "fixed",
        startTime: "16:00",
        endTime: "18:00",
        durationMinutes: 120,
        source: "natural_language",
      },
    ],
    clarifications: [],
    updatedAt: now,
  };
  await targetDb.dailyAvailability.put(dailyAvail);

  // Modified weekly availability profile
  const customWeekly = createDefaultWeeklyAvailabilityProfile();
  customWeekly.days[1] = {
    ...customWeekly.days[1],
    defaultStudyMinutes: 360,
    commitments: [
      {
        id: "wcomm-1",
        label: "Evening coaching",
        category: "coaching",
        flexibility: "fixed",
        startTime: "17:00",
        endTime: "19:00",
        durationMinutes: 120,
        source: "recurring",
      },
    ],
  };
  await targetDb.weeklyAvailability.put(customWeekly);

  // Dexie v8 foundation stores
  await targetDb.examBlueprints.put({
    id: "bp-reset-1",
    kind: "weekly_test",
    title: "Weekly Test Draft",
    subjectId: "physics",
    chapterIds: [activeChapterId],
    totalMarks: 20,
    durationMinutes: 30,
    difficulty: "Medium",
    questionCount: 5,
    sourcePolicy: "mixed",
    status: "scheduled",
    scheduledDate: "2026-12-21",
    userDefined: true,
    createdAt: now,
    updatedAt: now,
  });
  await targetDb.examDrafts.put({
    assessmentId: "draft-reset-1",
    answers: { "loc-phy-1": { selectedOptionIndex: 0 } },
    remainingSeconds: 600,
    updatedAt: now,
  });
  await targetDb.pyqPapers.put({
    id: "pyq-paper-reset-1",
    subjectId: "physics",
    year: 2024,
    academicYear: "2023-24",
    paperSet: "Set-1",
    title: "Physics 2024 Set-1",
    sourceNote: "User-entered PYQ paper",
    verificationStatus: "user_entered",
    createdAt: now,
    updatedAt: now,
  });
  await targetDb.examNotices.bulkPut([
    {
      id: "notice-official-1",
      sourceId: "cbse_circulars_portal",
      title: "Verified Notice",
      url: "https://cbseacademic.nic.in/circulars.html",
      summary: "Verified CBSE notice",
      publishedDate: "2026-12-01",
      relevance: "high",
      affectedSubjects: ["physics"],
      verificationStatus: "official_verified",
      isRead: true,
      dismissed: true,
      fetchedAt: now,
    },
    {
      id: "notice-unverified-1",
      sourceId: "cbse_circulars_portal",
      title: "Unverified Notice",
      url: "https://cbseacademic.nic.in/unverified.html",
      summary: "Should be removed on reset",
      publishedDate: null,
      relevance: "low",
      affectedSubjects: [],
      verificationStatus: "unverified_metadata",
      isRead: false,
      dismissed: false,
      fetchedAt: now,
    },
  ]);

  // Sanity check that EVERY SINGLE store in ALL_STUDY_ARC_STORE_NAMES has at least 1 record
  for (const storeName of ALL_STUDY_ARC_STORE_NAMES) {
    const count = await targetDb.table(storeName).count();
    expect(count, `Expected store ${storeName} to be populated before reset`).toBeGreaterThan(0);
  }
}

describe("Complete Application Reset", () => {
  let testDb: StudyArcDatabase;
  let memoryStorage: MemoryStorage;

  beforeEach(async () => {
    memoryStorage = new MemoryStorage();
    vi.stubGlobal("localStorage", memoryStorage);
    memoryStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({
        dailyGoalMinutes: 300,
        streakMinMinutes: 60,
        boardExamDate: "2028-03-01",
        darkMode: false,
      })
    );
    memoryStorage.setItem(
      LEGACY_STORAGE_KEY,
      JSON.stringify({ isDemoSeeded: false, xp: 999, sessions: [{ id: "old" }] })
    );
    memoryStorage.setItem(
      CUSTOM_MANIFEST_URL_KEY,
      "https://example.com/custom-cbse.json"
    );

    testDb = await createInitializedTestDb();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await destroyTestDb(testDb);
  });

  it("clears all user stores, resets progress/XP/streaks/preferences, and preserves verified official CBSE curriculum & notices", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: true });

    const res = await resetDatabaseToCleanPlaceholders(testDb, {
      clearLocalStorage: true,
    });

    expect(res.preservedOfficialChaptersCount).toBe(1);
    expect(res.restoredChaptersCount).toBe(1);
    expect(res.clearedUserStoreCount).toBe(CLEARED_USER_STORE_NAMES.length);

    // Every user-data store must be strictly empty
    for (const storeName of CLEARED_USER_STORE_NAMES) {
      const count = await testDb.table(storeName).count();
      expect(count, `Expected ${storeName} to be empty after reset`).toBe(0);
    }

    // Progress must be zeroed
    const prog = await testDb.progress.get("main");
    expect(prog).toBeDefined();
    expect(prog!.xp).toBe(0);
    expect(prog!.streakDays).toBe(0);
    expect(prog!.longestStreakDays).toBe(0);
    expect(prog!.lastStudyDate).toBeNull();
    expect(prog!.activities).toEqual([]);
    expect(prog!.schemaVersion).toBe(8);

    // Official CBSE notices preserved with read/dismissed wiped; unverified removed
    const notices = await testDb.examNotices.toArray();
    expect(notices).toHaveLength(1);
    expect(notices[0].id).toBe("notice-official-1");
    expect(notices[0].isRead).toBe(false);
    expect(notices[0].dismissed).toBe(false);

    // Official CBSE chapter preserved with wiped personal progress & notes; user/archived deleted
    const chapters = await testDb.chapters.toArray();
    expect(chapters).toHaveLength(1);
    expect(chapters[0].id).toBe("cbse-phy-01-official");
    expect(chapters[0].originType).toBe("official_cbse");
    expect(chapters[0].status).toBe("Not Started");
    expect(chapters[0].progressPercent).toBe(0);
    expect(chapters[0].notes).toBe("");
    expect(chapters[0].archived).toBe(false);

    // Missions regenerated fresh and uncompleted
    const missions = await testDb.missions.toArray();
    expect(missions.length).toBeGreaterThan(0);
    expect(missions.every((m) => !m.completed && m.completedAt === null)).toBe(true);

    // Curriculum meta preserved cleanly with custom URL & lastError cleared
    const meta = await testDb.curriculumMeta.get("main");
    expect(meta?.localCurriculumVersion).toBe("2026.2");
    expect(meta?.lastManifestUrl).toBe(DEFAULT_MANIFEST_PATH);
    expect(meta?.lastError).toBeNull();

    // Starter questions restored with NO bookmarks and custom user question deleted
    const questions = await testDb.questions.toArray();
    expect(questions).toHaveLength(STARTER_LOCAL_QUESTIONS.length);
    expect(questions.every((q) => q.bookmarked === false)).toBe(true);

    // Default profile, policy, weekly availability, and subjects restored
    const defaults = getDefaultPreferences();
    const profile = await testDb.studentProfile.get("main");
    expect(profile?.name).toBe(createDefaultStudentProfile(defaults.dailyGoalMinutes).name);
    expect(profile?.dailyAvailableMinutes).toBe(defaults.dailyGoalMinutes);

    const policy = await testDb.progressionPolicy.get("default");
    expect(policy?.version).toBe(1);

    const expectedWeekly = createDefaultWeeklyAvailabilityProfile();
    const weekly = await testDb.weeklyAvailability.get("main");
    expect(weekly?.days).toHaveLength(7);
    expect(weekly?.days[1].defaultStudyMinutes).toBe(
      expectedWeekly.days[1].defaultStudyMinutes
    );
    expect(weekly?.days[1].commitments).toEqual(expectedWeekly.days[1].commitments);
    expect(weekly?.days[1].commitments.find((c) => c.id === "wcomm-1")).toBeUndefined();

    const subjects = await testDb.subjects.toArray();
    expect(subjects).toHaveLength(SUBJECTS.length);

    // User custom dependency removed
    const deps = await testDb.chapterDependencies.toArray();
    expect(deps.find((d) => d.id === "dep-user-1")).toBeUndefined();

    // localStorage reset to defaults and legacy/custom keys removed
    expect(memoryStorage.getItem(LEGACY_STORAGE_KEY)).toBeNull();
    expect(memoryStorage.getItem(CUSTOM_MANIFEST_URL_KEY)).toBeNull();
    expect(JSON.parse(memoryStorage.getItem(PREFS_STORAGE_KEY) || "{}")).toEqual(defaults);
  });

  it("falls back to clean placeholder chapters when no verified official CBSE chapters exist", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: false });

    const res = await resetDatabaseToCleanPlaceholders(testDb, {
      clearLocalStorage: true,
    });

    expect(res.preservedOfficialChaptersCount).toBe(0);
    const chapters = await testDb.chapters.toArray();
    const expectedPlaceholders = buildPlaceholderChapters();
    expect(chapters.length).toBe(expectedPlaceholders.length);
    expect(
      chapters.every(
        (c) =>
          c.isPlaceholder &&
          c.progressPercent === 0 &&
          c.status === "Not Started"
      )
    ).toBe(true);

    const meta = await testDb.curriculumMeta.get("main");
    expect(meta?.localCurriculumVersion).toBeNull();
    expect(meta?.lastManifestUrl).toBe(DEFAULT_MANIFEST_PATH);
  });

  it("does not resurrect deleted records or stale preferences on simulated reload (initializeStudyDatabase)", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: true });
    await resetDatabaseToCleanPlaceholders(testDb, { clearLocalStorage: true });

    const dbName = testDb.name;
    testDb.close();

    const reloadedDb = new StudyArcDatabase(dbName);
    await initializeStudyDatabase(reloadedDb);

    try {
      for (const storeName of CLEARED_USER_STORE_NAMES) {
        expect(await reloadedDb.table(storeName).count()).toBe(0);
      }
      const prog = await reloadedDb.progress.get("main");
      expect(prog?.xp).toBe(0);
      expect(prog?.streakDays).toBe(0);
      expect(prog?.activities).toEqual([]);
      expect(await reloadedDb.chapters.count()).toBe(1);
      expect((await reloadedDb.questions.toArray()).every((q) => !q.bookmarked)).toBe(true);
    } finally {
      reloadedDb.close();
      // Re-assign so afterEach deletes cleanly
      testDb = new StudyArcDatabase(dbName);
    }
  });

  it("supports backup export, validation, and restore cleanly after reset", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: true });
    const resetRes = await resetDatabaseToCleanPlaceholders(testDb, {
      clearLocalStorage: true,
    });

    // Export clean post-reset backup
    const cleanBackup = await exportBackupData(resetRes.defaultPreferences, testDb);
    const validatedClean = validateBackupPayload(cleanBackup);
    expect(validatedClean.valid).toBe(true);
    if (!validatedClean.valid) return;

    expect(validatedClean.backup.data.progress.xp).toBe(0);
    expect(validatedClean.backup.data.studyTasks).toEqual([]);
    expect(validatedClean.backup.data.dailyAvailability).toEqual([]);

    // Restore clean backup into a fresh isolated DB
    const restoreTarget = new StudyArcDatabase(createIsolatedDbName("study_arc_restore"));
    try {
      await initializeStudyDatabase(restoreTarget);
      await importBackupData(validatedClean.backup, restoreTarget);
      expect((await restoreTarget.progress.get("main"))?.xp).toBe(0);
      expect(await restoreTarget.chapters.count()).toBe(1);
      expect(await restoreTarget.studyTasks.count()).toBe(0);
    } finally {
      await destroyTestDb(restoreTarget);
    }
  });

  it("rolls back atomically and leaves localStorage untouched when reset fails mid-transaction", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: true });
    const beforePrefs = memoryStorage.getItem(PREFS_STORAGE_KEY);
    const beforeLegacy = memoryStorage.getItem(LEGACY_STORAGE_KEY);
    const beforeManifest = memoryStorage.getItem(CUSTOM_MANIFEST_URL_KEY);

    // Inject a failure during the verification/write phase inside the rw transaction
    vi.spyOn(testDb.weeklyAvailability, "put").mockRejectedValueOnce(
      new Error("Simulated IndexedDB quota failure")
    );

    await expect(
      resetDatabaseToCleanPlaceholders(testDb, { clearLocalStorage: true })
    ).rejects.toThrow("Simulated IndexedDB quota failure");

    // Verify Dexie rolled back — original user data MUST remain intact
    expect((await testDb.progress.get("main"))?.xp).toBe(980);
    expect(await testDb.studyTasks.count()).toBe(1);
    expect(await testDb.studySessions.count()).toBe(1);
    expect(await testDb.mistakes.count()).toBe(1);
    expect(await testDb.dailyAvailability.count()).toBe(1);
    // 12 initial placeholder chapters + 3 added chapters in populateAll28StoresWithUserData
    expect(await testDb.chapters.count()).toBe(15);

    // Verify localStorage was NOT cleared or overwritten
    expect(memoryStorage.getItem(PREFS_STORAGE_KEY)).toBe(beforePrefs);
    expect(memoryStorage.getItem(LEGACY_STORAGE_KEY)).toBe(beforeLegacy);
    expect(memoryStorage.getItem(CUSTOM_MANIFEST_URL_KEY)).toBe(beforeManifest);
  });

  it("serializes concurrent double-reset calls cleanly into a single consistent reset", async () => {
    await populateAll28StoresWithUserData(testDb, { includeOfficialChapter: true });

    const [r1, r2] = await Promise.all([
      resetDatabaseToCleanPlaceholders(testDb, { clearLocalStorage: true }),
      resetDatabaseToCleanPlaceholders(testDb, { clearLocalStorage: true }),
    ]);

    expect(r1.restoredAt).toBe(r2.restoredAt);
    expect((await testDb.progress.get("main"))?.xp).toBe(0);
    for (const storeName of CLEARED_USER_STORE_NAMES) {
      expect(await testDb.table(storeName).count()).toBe(0);
    }
  });
});
