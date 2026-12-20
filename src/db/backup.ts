import {
  ACADEMIC_YEAR,
  SUBJECTS,
  buildPlaceholderChapters,
  isValidSubjectId,
} from "../data/curriculum";
import type {
  AcademicProgressionPolicyRecord,
  ChapterDependencyRecord,
  ChapterRecord,
  ChapterReferenceStatus,
  ChapterStatus,
  CurriculumMetaRecord,
  ExamNoticeRecord,
  MissionKey,
  MissionRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  ProgressRecord,
  QuestionRecord,
  RevisionItemRecord,
  SourceFetchState,
  StudentProfileRecord,
  StudyArcBackup,
  StudyTaskRecord,
  TaskPriority,
  UserPreferences,
  XpTransactionRecord,
} from "../types";
import {
  deriveStatusFromPercent,
  getDefaultPreferences,
  loadPreferences,
  resetStoredPreferences,
  savePreferences,
} from "../utils/gamification";
import { calculateStudyStreak } from "../utils/streakEngine";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../academic/academicProgression";
import { suggestVerifiedDependenciesForChapters } from "../academic/curriculumGraph";
import {
  createInitialCurriculumMeta,
  createInitialSourceFetchStates,
} from "../curriculum/curriculumSyncEngine";
import {
  DEFAULT_MANIFEST_PATH,
  setConfiguredManifestUrl,
} from "../curriculum/manifestClient";
import { createDefaultWeeklyAvailabilityProfile } from "../planner/availabilityEngine";
import { STARTER_LOCAL_QUESTIONS } from "../questions/questionRepository";
import { enforceQuestionProvenance } from "./academic";
import { clearDbInitLock, waitForActiveDbInit } from "./bootstrap";
import {
  createEmptyProgressRecord,
  createMissionsForChapter,
  isValidIsoCalendarDate,
  reconcileStudySessions,
  UNAVAILABLE_CHAPTER_ID,
  VALID_CHAPTER_REF_STATUSES,
  VALID_MISSION_KEYS,
  VALID_STATUSES,
  VALID_TASK_PRIORITIES,
} from "./helpers";
import {
  ALL_STUDY_ARC_STORE_NAMES,
  CLEARED_USER_STORE_NAMES,
  CURRENT_BACKUP_VERSION,
  CURRENT_SCHEMA_VERSION,
  db,
  type StudyArcDatabase,
} from "./schema";

export interface CompleteResetResult {
  defaultPreferences: UserPreferences;
  preservedOfficialChaptersCount: number;
  restoredChaptersCount: number;
  clearedUserStoreCount: number;
  restoredAt: string;
}

const activeResetLocks = new WeakMap<StudyArcDatabase, Promise<CompleteResetResult>>();

export async function resetDatabaseToCleanPlaceholders(
  targetDb: StudyArcDatabase = db,
  options?: { clearLocalStorage?: boolean }
): Promise<CompleteResetResult> {
  const existingReset = activeResetLocks.get(targetDb);
  if (existingReset) {
    return existingReset;
  }

  const runReset = async (): Promise<CompleteResetResult> => {
    await waitForActiveDbInit(targetDb);

    await targetDb.open();

    const defaultPreferences = getDefaultPreferences();
    const restoredAt = new Date().toISOString();
    const shouldClearLocalStorage = options?.clearLocalStorage ?? targetDb === db;
    let preservedOfficialChaptersCount = 0;
    let restoredChaptersCount = 0;

    await targetDb.transaction(
      "rw",
      ALL_STUDY_ARC_STORE_NAMES.map((storeName) => targetDb.table(storeName)),
      async () => {
        // Read official verified CBSE curriculum & notices BEFORE clearing so we preserve them cleanly.
        const [existingChapters, existingMeta, existingSources, existingNotices] =
          await Promise.all([
            targetDb.chapters.toArray(),
            targetDb.curriculumMeta.get("main"),
            targetDb.curriculumSources.toArray(),
            targetDb.examNotices.toArray(),
          ]);

        const officialChapters = existingChapters.filter(
          (ch) =>
            ch.originType === "official_cbse" &&
            !ch.isPlaceholder &&
            !ch.archived
        );

        const preserveOfficialCurriculum = officialChapters.length > 0;
        preservedOfficialChaptersCount = preserveOfficialCurriculum
          ? officialChapters.length
          : 0;

        const restoredChapters: ChapterRecord[] = preserveOfficialCurriculum
          ? officialChapters.map((ch) => ({
              ...ch,
              status: "Not Started" as ChapterStatus,
              progressPercent: 0,
              notes: "",
              previousTitle: undefined,
              archived: false,
              archivedAt: null,
              replacedByChapterId: null,
              updatedAt: restoredAt,
            }))
          : buildPlaceholderChapters().map((ch) => ({
              ...ch,
              updatedAt: restoredAt,
            }));

        restoredChaptersCount = restoredChapters.length;

        const missions: MissionRecord[] = [];
        for (const ch of restoredChapters) {
          missions.push(...createMissionsForChapter(ch));
        }

        const verifiedDependencies = suggestVerifiedDependenciesForChapters(
          restoredChapters,
          []
        );

        const cleanStarterQuestions: QuestionRecord[] = STARTER_LOCAL_QUESTIONS.map(
          (q) => ({
            ...q,
            bookmarked: false,
          })
        );

        const restoredMeta: CurriculumMetaRecord =
          preserveOfficialCurriculum && existingMeta
            ? {
                ...existingMeta,
                id: "main",
                lastError: null,
                lastManifestUrl: DEFAULT_MANIFEST_PATH,
              }
            : createInitialCurriculumMeta();

        const restoredSources: SourceFetchState[] =
          preserveOfficialCurriculum && existingSources.length > 0
            ? existingSources.map((src) => ({
                ...src,
                lastError: null,
              }))
            : createInitialSourceFetchStates();

        const restoredNotices: ExamNoticeRecord[] = existingNotices
          .filter((n) => n.verificationStatus === "official_verified")
          .map((n) => ({
            ...n,
            isRead: false,
            dismissed: false,
          }));

        const emptyProgress: ProgressRecord = {
          ...createEmptyProgressRecord(),
          xp: 0,
          streakDays: 0,
          longestStreakDays: 0,
          lastStudyDate: null,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          activities: [],
          updatedAt: restoredAt,
        };

        await Promise.all(
          ALL_STUDY_ARC_STORE_NAMES.map((storeName) =>
            targetDb.table(storeName).clear()
          )
        );

        await targetDb.subjects.bulkPut(SUBJECTS);
        await targetDb.chapters.bulkPut(restoredChapters);
        await targetDb.missions.bulkPut(missions);
        await targetDb.progress.put(emptyProgress);
        await targetDb.studentProfile.put(
          createDefaultStudentProfile(defaultPreferences.dailyGoalMinutes)
        );
        await targetDb.progressionPolicy.put(createDefaultProgressionPolicy());
        if (verifiedDependencies.length > 0) {
          await targetDb.chapterDependencies.bulkPut(verifiedDependencies);
        }
        await targetDb.questions.bulkPut(cleanStarterQuestions);
        await targetDb.curriculumMeta.put(restoredMeta);
        await targetDb.curriculumSources.bulkPut(restoredSources);
        await targetDb.weeklyAvailability.put(createDefaultWeeklyAvailabilityProfile());
        if (restoredNotices.length > 0) {
          await targetDb.examNotices.bulkPut(restoredNotices);
        }

        // Atomic post-reset verification inside the same transaction.
        // Throwing here rolls back all stores so partial resets can never commit.
        const userStoreChecks = await Promise.all(
          CLEARED_USER_STORE_NAMES.map(async (storeName) => ({
            storeName,
            count: await targetDb.table(storeName).count(),
          }))
        );
        const nonEmptyStores = userStoreChecks.filter((entry) => entry.count !== 0);
        if (nonEmptyStores.length > 0) {
          throw new Error(
            `Reset verification failed: stores not empty (${nonEmptyStores
              .map((s) => `${s.storeName}=${s.count}`)
              .join(", ")}).`
          );
        }

        const [
          verifiedProgress,
          completedMissionsCount,
          dirtyChaptersCount,
          bookmarkedQuestionsCount,
          dirtyNoticesCount,
        ] = await Promise.all([
          targetDb.progress.get("main"),
          targetDb.missions.filter((m) => m.completed).count(),
          targetDb.chapters
            .filter(
              (c) =>
                c.progressPercent !== 0 ||
                c.status !== "Not Started" ||
                (!c.isPlaceholder && c.notes.length > 0)
            )
            .count(),
          targetDb.questions.filter((q) => Boolean(q.bookmarked)).count(),
          targetDb.examNotices
            .filter(
              (n) =>
                n.verificationStatus !== "official_verified" ||
                n.isRead ||
                n.dismissed
            )
            .count(),
        ]);

        if (
          !verifiedProgress ||
          verifiedProgress.xp !== 0 ||
          verifiedProgress.streakDays !== 0 ||
          verifiedProgress.longestStreakDays !== 0 ||
          verifiedProgress.lastStudyDate !== null ||
          verifiedProgress.activities.length !== 0
        ) {
          throw new Error(
            "Reset verification failed: progress record was not restored to zero XP and empty history."
          );
        }

        if (completedMissionsCount > 0) {
          throw new Error(
            `Reset verification failed: ${completedMissionsCount} completed missions remained.`
          );
        }
        if (dirtyChaptersCount > 0) {
          throw new Error(
            `Reset verification failed: ${dirtyChaptersCount} chapters retained progress or notes.`
          );
        }
        if (bookmarkedQuestionsCount > 0) {
          throw new Error(
            `Reset verification failed: ${bookmarkedQuestionsCount} bookmarked questions remained.`
          );
        }
        if (dirtyNoticesCount > 0) {
          throw new Error(
            `Reset verification failed: ${dirtyNoticesCount} unverified or read notices remained.`
          );
        }
      }
    );

    // Clear localStorage strictly AFTER the IndexedDB transaction commits successfully.
    if (shouldClearLocalStorage) {
      resetStoredPreferences();
      setConfiguredManifestUrl(null);
    }

    return {
      defaultPreferences,
      preservedOfficialChaptersCount,
      restoredChaptersCount,
      clearedUserStoreCount: CLEARED_USER_STORE_NAMES.length,
      restoredAt,
    };
  };

  const promise = runReset().finally(() => {
    activeResetLocks.delete(targetDb);
    clearDbInitLock(targetDb);
  });

  activeResetLocks.set(targetDb, promise);
  return promise;
}

export const performCompleteApplicationReset = resetDatabaseToCleanPlaceholders;

export async function exportBackupData(
  preferences: UserPreferences,
  targetDb: StudyArcDatabase = db
): Promise<StudyArcBackup> {
  const [
    subjects,
    chapters,
    missions,
    studySessions,
    progressRec,
    studyTasks,
    revisionItems,
    xpTransactions,
    practiceLogs,
    studentProfile,
    progressionPolicy,
    academicProgressionHistory,
    exams,
    chapterDependencies,
    prerequisiteUnlocks,
    questions,
    questionAttempts,
    assessments,
    assessmentResults,
    mistakes,
    scheduleRecommendations,
    curriculumMeta,
    curriculumSources,
    curriculumPendingUpdates,
    curriculumUpdateHistory,
    chapterIdMappings,
    dailyAvailability,
    weeklyAvailability,
    examBlueprints,
    examDrafts,
    pyqPapers,
    examNotices,
  ] = await Promise.all([
    targetDb.subjects.orderBy("order").toArray(),
    targetDb.chapters.toArray(),
    targetDb.missions.toArray(),
    targetDb.studySessions.toArray(),
    targetDb.progress.get("main"),
    targetDb.studyTasks.toArray(),
    targetDb.revisionItems.toArray(),
    targetDb.xpTransactions.toArray(),
    targetDb.practiceLogs.toArray(),
    targetDb.studentProfile.get("main"),
    targetDb.progressionPolicy.get("default"),
    targetDb.academicProgressionHistory.toArray(),
    targetDb.exams.toArray(),
    targetDb.chapterDependencies.toArray(),
    targetDb.prerequisiteUnlocks.toArray(),
    targetDb.questions.toArray(),
    targetDb.questionAttempts.toArray(),
    targetDb.assessments.toArray(),
    targetDb.assessmentResults.toArray(),
    targetDb.mistakes.toArray(),
    targetDb.scheduleRecommendations.toArray(),
    targetDb.curriculumMeta.get("main"),
    targetDb.curriculumSources.toArray(),
    targetDb.curriculumPendingUpdates.toArray(),
    targetDb.curriculumUpdateHistory.toArray(),
    targetDb.chapterIdMappings.toArray(),
    targetDb.dailyAvailability.toArray(),
    targetDb.weeklyAvailability.get("main"),
    targetDb.examBlueprints.toArray(),
    targetDb.examDrafts.toArray(),
    targetDb.pyqPapers.toArray(),
    targetDb.examNotices.toArray(),
  ]);

  const reconciledSessions = reconcileStudySessions(chapters, studySessions);

  return {
    schema: "study-arc-backup",
    version: CURRENT_BACKUP_VERSION,
    academicYear: curriculumMeta?.academicYear || ACADEMIC_YEAR,
    exportedAt: new Date().toISOString(),
    preferences,
    data: {
      subjects: subjects.length > 0 ? subjects : SUBJECTS,
      chapters,
      missions,
      studySessions: reconciledSessions,
      progress: progressRec ?? createEmptyProgressRecord(),
      studyTasks,
      revisionItems,
      xpTransactions,
      practiceLogs,
      studentProfile: studentProfile ?? null,
      progressionPolicy: progressionPolicy ?? null,
      academicProgressionHistory,
      exams,
      chapterDependencies,
      prerequisiteUnlocks,
      questions,
      questionAttempts,
      assessments,
      assessmentResults,
      mistakes,
      scheduleRecommendations,
      curriculumMeta: curriculumMeta ?? null,
      curriculumSources,
      curriculumPendingUpdates,
      curriculumUpdateHistory,
      chapterIdMappings,
      dailyAvailability,
      weeklyAvailability: weeklyAvailability ?? null,
      examBlueprints,
      examDrafts,
      pyqPapers,
      examNotices,
    },
  };
}

export function validateBackupPayload(
  raw: unknown
): { valid: true; backup: StudyArcBackup } | { valid: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Backup file must be a valid JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== "study-arc-backup") {
    return {
      valid: false,
      error: "Invalid backup schema. Expected 'study-arc-backup'.",
    };
  }
  if (
    typeof obj.version !== "number" ||
    !Number.isInteger(obj.version) ||
    obj.version < 1 ||
    obj.version > CURRENT_BACKUP_VERSION
  ) {
    return {
      valid: false,
      error: "Unsupported backup version.",
    };
  }
  if (!obj.data || typeof obj.data !== "object") {
    return { valid: false, error: "Missing 'data' section in backup file." };
  }

  const data = obj.data as Record<string, unknown>;
  if (
    !Array.isArray(data.subjects) ||
    !Array.isArray(data.chapters) ||
    !Array.isArray(data.missions) ||
    !Array.isArray(data.studySessions)
  ) {
    return {
      valid: false,
      error:
        "Backup data must include subjects, chapters, missions, and studySessions arrays.",
    };
  }

  if (!data.progress || typeof data.progress !== "object") {
    return { valid: false, error: "Backup data is missing progress record." };
  }

  for (const ch of data.chapters) {
    if (!ch || typeof ch !== "object") {
      return { valid: false, error: "Invalid chapter entry in backup." };
    }
    const c = ch as Record<string, unknown>;
    if (
      typeof c.id !== "string" ||
      typeof c.title !== "string" ||
      !isValidSubjectId(String(c.subjectId))
    ) {
      return {
        valid: false,
        error: "Backup contains a chapter with invalid id, title, or subjectId.",
      };
    }
    if (!VALID_STATUSES.includes(c.status as ChapterStatus)) {
      return {
        valid: false,
        error: `Invalid chapter status '${String(c.status)}' in backup.`,
      };
    }
    if (
      typeof c.progressPercent !== "number" ||
      !Number.isFinite(c.progressPercent) ||
      c.progressPercent < 0 ||
      c.progressPercent > 100
    ) {
      return {
        valid: false,
        error: `Invalid progressPercent for chapter '${c.title}'.`,
      };
    }
  }

  for (const m of data.missions) {
    if (!m || typeof m !== "object") {
      return { valid: false, error: "Invalid mission entry in backup." };
    }
    const mission = m as Record<string, unknown>;
    if (
      typeof mission.id !== "string" ||
      typeof mission.chapterId !== "string" ||
      !isValidSubjectId(String(mission.subjectId)) ||
      !VALID_MISSION_KEYS.includes(mission.key as MissionKey)
    ) {
      return { valid: false, error: "Backup contains an invalid mission record." };
    }
  }

  for (const s of data.studySessions) {
    if (!s || typeof s !== "object") {
      return { valid: false, error: "Invalid study session entry in backup." };
    }
    const sess = s as Record<string, unknown>;
    if (
      typeof sess.id !== "string" ||
      !isValidSubjectId(String(sess.subjectId)) ||
      typeof sess.chapterId !== "string" ||
      typeof sess.chapterTitle !== "string" ||
      typeof sess.minutes !== "number" ||
      !Number.isFinite(sess.minutes) ||
      sess.minutes < 0 ||
      typeof sess.xpEarned !== "number" ||
      !Number.isFinite(sess.xpEarned) ||
      sess.xpEarned < 0
    ) {
      return { valid: false, error: "Backup contains an invalid study session." };
    }
    if (
      sess.chapterReferenceStatus !== undefined &&
      !VALID_CHAPTER_REF_STATUSES.includes(
        sess.chapterReferenceStatus as ChapterReferenceStatus
      )
    ) {
      return {
        valid: false,
        error: `Invalid chapterReferenceStatus '${String(sess.chapterReferenceStatus)}' in backup.`,
      };
    }
  }

  if (data.studyTasks !== undefined) {
    if (!Array.isArray(data.studyTasks)) {
      return { valid: false, error: "Backup studyTasks must be an array." };
    }
    for (const t of data.studyTasks) {
      if (!t || typeof t !== "object") {
        return { valid: false, error: "Invalid study task entry in backup." };
      }
      const task = t as Record<string, unknown>;
      if (
        typeof task.id !== "string" ||
        typeof task.title !== "string" ||
        !task.title.trim() ||
        !isValidSubjectId(String(task.subjectId)) ||
        !isValidIsoCalendarDate(task.plannedDate) ||
        typeof task.plannedMinutes !== "number" ||
        !Number.isFinite(task.plannedMinutes) ||
        task.plannedMinutes < 5 ||
        task.plannedMinutes > 240 ||
        !VALID_TASK_PRIORITIES.includes(task.priority as TaskPriority) ||
        (task.status !== "pending" && task.status !== "completed")
      ) {
        return { valid: false, error: "Backup contains an invalid study task." };
      }
    }
  }

  if (data.revisionItems !== undefined) {
    if (!Array.isArray(data.revisionItems)) {
      return { valid: false, error: "Backup revisionItems must be an array." };
    }
    for (const r of data.revisionItems) {
      if (!r || typeof r !== "object") {
        return { valid: false, error: "Invalid revision entry in backup." };
      }
      const rev = r as Record<string, unknown>;
      if (
        typeof rev.id !== "string" ||
        !isValidSubjectId(String(rev.subjectId)) ||
        typeof rev.chapterId !== "string" ||
        typeof rev.nextDueDate !== "string" ||
        !Array.isArray(rev.history)
      ) {
        return { valid: false, error: "Backup contains an invalid revision record." };
      }
    }
  }

  if (data.xpTransactions !== undefined) {
    if (!Array.isArray(data.xpTransactions)) {
      return { valid: false, error: "Backup xpTransactions must be an array." };
    }
    for (const tx of data.xpTransactions) {
      if (!tx || typeof tx !== "object") {
        return { valid: false, error: "Invalid XP transaction entry in backup." };
      }
      const rec = tx as Record<string, unknown>;
      const isReversal = rec.sourceType === "study_task_reversal";
      if (
        typeof rec.id !== "string" ||
        typeof rec.sourceKey !== "string" ||
        typeof rec.amount !== "number" ||
        !Number.isFinite(rec.amount) ||
        (!isReversal && rec.amount < 0) ||
        (isReversal && rec.amount > 0)
      ) {
        return { valid: false, error: "Backup contains an invalid XP transaction." };
      }
    }
  }

  if (data.practiceLogs !== undefined) {
    if (!Array.isArray(data.practiceLogs)) {
      return { valid: false, error: "Backup practiceLogs must be an array." };
    }
    for (const p of data.practiceLogs) {
      if (!p || typeof p !== "object") {
        return { valid: false, error: "Invalid practice log entry in backup." };
      }
      const rec = p as Record<string, unknown>;
      if (
        typeof rec.id !== "string" ||
        !isValidSubjectId(String(rec.subjectId)) ||
        typeof rec.chapterId !== "string" ||
        typeof rec.totalCount !== "number" ||
        rec.totalCount <= 0
      ) {
        return { valid: false, error: "Backup contains an invalid practice log." };
      }
    }
  }

  const optionalArrayFields = [
    "academicProgressionHistory",
    "exams",
    "chapterDependencies",
    "prerequisiteUnlocks",
    "questions",
    "questionAttempts",
    "assessments",
    "assessmentResults",
    "mistakes",
    "scheduleRecommendations",
    "curriculumSources",
    "curriculumPendingUpdates",
    "curriculumUpdateHistory",
    "chapterIdMappings",
    "dailyAvailability",
    "examBlueprints",
    "examDrafts",
    "pyqPapers",
    "examNotices",
  ] as const;
  for (const field of optionalArrayFields) {
    if (data[field] !== undefined && !Array.isArray(data[field])) {
      return { valid: false, error: `Backup ${field} must be an array.` };
    }
  }

  if (Array.isArray(data.examBlueprints)) {
    for (const bp of data.examBlueprints) {
      if (!bp || typeof bp !== "object" || typeof (bp as Record<string, unknown>).id !== "string") {
        return { valid: false, error: "Backup contains an invalid exam blueprint record." };
      }
    }
  }
  if (Array.isArray(data.examDrafts)) {
    for (const draft of data.examDrafts) {
      const d = draft as Record<string, unknown>;
      if (
        !draft ||
        typeof draft !== "object" ||
        typeof d.assessmentId !== "string" ||
        !d.answers ||
        typeof d.answers !== "object"
      ) {
        return { valid: false, error: "Backup contains an invalid exam draft record." };
      }
    }
  }
  if (Array.isArray(data.pyqPapers)) {
    for (const paper of data.pyqPapers) {
      const p = paper as Record<string, unknown>;
      if (
        !paper ||
        typeof paper !== "object" ||
        typeof p.id !== "string" ||
        !isValidSubjectId(String(p.subjectId)) ||
        typeof p.year !== "number" ||
        !Number.isFinite(p.year)
      ) {
        return { valid: false, error: "Backup contains an invalid PYQ paper record." };
      }
    }
  }
  if (Array.isArray(data.examNotices)) {
    for (const notice of data.examNotices) {
      const n = notice as Record<string, unknown>;
      if (
        !notice ||
        typeof notice !== "object" ||
        typeof n.id !== "string" ||
        typeof n.url !== "string"
      ) {
        return { valid: false, error: "Backup contains an invalid exam notice record." };
      }
    }
  }

  const prog = data.progress as Record<string, unknown>;
  if (typeof prog.xp !== "number" || prog.xp < 0 || typeof prog.streakDays !== "number" || prog.streakDays < 0) {
    return { valid: false, error: "Backup progress contains invalid XP or streak values." };
  }

  return { valid: true, backup: raw as StudyArcBackup };
}

export async function importBackupData(
  backup: StudyArcBackup,
  targetDb: StudyArcDatabase = db
): Promise<UserPreferences> {
  const normalizedSubjects =
    backup.data.subjects.length === SUBJECTS.length
      ? backup.data.subjects.map((s) => ({
          ...s,
          academicYear: s.academicYear || ACADEMIC_YEAR,
        }))
      : SUBJECTS;

  const normalizedChapters = backup.data.chapters.map((ch) => ({
    ...ch,
    academicYear: ch.academicYear || ACADEMIC_YEAR,
    progressPercent: Math.max(0, Math.min(100, Math.round(ch.progressPercent))),
    status: deriveStatusFromPercent(ch.progressPercent),
  }));

  const chaptersById = new Map(normalizedChapters.map((c) => [c.id, c]));

  const reconciledSessions = reconcileStudySessions(
    normalizedChapters,
    backup.data.studySessions
  );

  const reconciledTasks: StudyTaskRecord[] = (backup.data.studyTasks ?? []).map((t) => {
    const ch = chaptersById.get(t.chapterId);
    const linked = Boolean(ch && ch.subjectId === t.subjectId);
    return {
      ...t,
      chapterId: linked && ch ? ch.id : UNAVAILABLE_CHAPTER_ID,
      chapterTitle: linked && ch ? ch.title : t.chapterTitle,
      chapterReferenceStatus: linked ? "linked" : "unavailable",
    };
  });

  const reconciledRevisions: RevisionItemRecord[] = (backup.data.revisionItems ?? []).map((r) => {
    const ch = chaptersById.get(r.chapterId);
    const linked = Boolean(ch && ch.subjectId === r.subjectId);
    return {
      ...r,
      chapterId: linked && ch ? ch.id : UNAVAILABLE_CHAPTER_ID,
      chapterTitle: linked && ch ? ch.title : r.chapterTitle,
      chapterReferenceStatus: linked ? "linked" : "unavailable",
    };
  });

  const importedPracticeLogs: PracticeLogRecord[] = backup.data.practiceLogs ?? [];

  const streakComputed = calculateStudyStreak({
    sessions: reconciledSessions,
    minDailyMinutes: backup.preferences?.streakMinMinutes ?? 25,
    previousLongestStreak:
      backup.data.progress.longestStreakDays ?? backup.data.progress.streakDays,
  });

  const normalizedProgress: ProgressRecord = {
    ...backup.data.progress,
    id: "main",
    schemaVersion: CURRENT_SCHEMA_VERSION,
    streakDays:
      reconciledSessions.length > 0
        ? streakComputed.currentStreak
        : backup.data.progress.streakDays,
    longestStreakDays: Math.max(
      backup.data.progress.longestStreakDays ?? 0,
      streakComputed.longestStreak,
      backup.data.progress.streakDays
    ),
    activities: Array.isArray(backup.data.progress.activities)
      ? backup.data.progress.activities
      : [],
    updatedAt: new Date().toISOString(),
  };

  const importedXpTransactions: XpTransactionRecord[] =
    backup.data.xpTransactions && backup.data.xpTransactions.length > 0
      ? backup.data.xpTransactions
      : normalizedProgress.xp > 0
        ? [
            {
              id: "tx-imported-baseline",
              sourceKey: "legacy:imported_baseline",
              sourceType: "legacy_baseline",
              amount: normalizedProgress.xp,
              label: "Imported Study Balance",
              detail: "Restored from backup",
              createdAt: new Date().toISOString(),
            },
          ]
        : [];

  const restoredProfile: StudentProfileRecord =
    backup.data.studentProfile ??
    createDefaultStudentProfile(backup.preferences?.dailyGoalMinutes || 120);
  const restoredPolicy: AcademicProgressionPolicyRecord =
    backup.data.progressionPolicy ?? createDefaultProgressionPolicy();
  const restoredQuestions: QuestionRecord[] =
    backup.data.questions && backup.data.questions.length > 0
      ? backup.data.questions.map((q) => enforceQuestionProvenance(q))
      : STARTER_LOCAL_QUESTIONS;
  const restoredDeps: ChapterDependencyRecord[] = (
    backup.data.chapterDependencies ?? []
  ).filter(
    (d) => chaptersById.has(d.chapterId) && chaptersById.has(d.prerequisiteChapterId)
  );
  const restoredUnlocks: PrerequisiteUnlockRecord[] = (
    backup.data.prerequisiteUnlocks ?? []
  ).filter(
    (u) => chaptersById.has(u.chapterId) && chaptersById.has(u.prerequisiteChapterId)
  );
  const restoredCurriculumMeta: CurriculumMetaRecord =
    backup.data.curriculumMeta ?? createInitialCurriculumMeta();
  const restoredCurriculumSources: SourceFetchState[] =
    backup.data.curriculumSources && backup.data.curriculumSources.length > 0
      ? backup.data.curriculumSources
      : createInitialSourceFetchStates();

  await targetDb.transaction(
    "rw",
    ALL_STUDY_ARC_STORE_NAMES.map((storeName) => targetDb.table(storeName)),
    async () => {
      await Promise.all(
        ALL_STUDY_ARC_STORE_NAMES.map((storeName) =>
          targetDb.table(storeName).clear()
        )
      );

      await targetDb.subjects.bulkPut(normalizedSubjects);
      if (normalizedChapters.length > 0) {
        await targetDb.chapters.bulkPut(normalizedChapters);
      }
      if (backup.data.missions.length > 0) {
        await targetDb.missions.bulkPut(backup.data.missions);
      }
      if (reconciledSessions.length > 0) {
        await targetDb.studySessions.bulkPut(reconciledSessions);
      }
      if (reconciledTasks.length > 0) {
        await targetDb.studyTasks.bulkPut(reconciledTasks);
      }
      if (reconciledRevisions.length > 0) {
        await targetDb.revisionItems.bulkPut(reconciledRevisions);
      }
      if (importedXpTransactions.length > 0) {
        await targetDb.xpTransactions.bulkPut(importedXpTransactions);
      }
      if (importedPracticeLogs.length > 0) {
        await targetDb.practiceLogs.bulkPut(importedPracticeLogs);
      }

      await targetDb.progress.put(normalizedProgress);
      await targetDb.studentProfile.put(restoredProfile);
      await targetDb.progressionPolicy.put(restoredPolicy);

      if ((backup.data.academicProgressionHistory?.length ?? 0) > 0) {
        await targetDb.academicProgressionHistory.bulkPut(
          backup.data.academicProgressionHistory!
        );
      }
      if ((backup.data.exams?.length ?? 0) > 0) {
        await targetDb.exams.bulkPut(backup.data.exams!);
      }
      if (restoredDeps.length > 0) {
        await targetDb.chapterDependencies.bulkPut(restoredDeps);
      }
      if (restoredUnlocks.length > 0) {
        await targetDb.prerequisiteUnlocks.bulkPut(restoredUnlocks);
      }
      if (restoredQuestions.length > 0) {
        await targetDb.questions.bulkPut(restoredQuestions);
      }
      if ((backup.data.questionAttempts?.length ?? 0) > 0) {
        await targetDb.questionAttempts.bulkPut(backup.data.questionAttempts!);
      }
      if ((backup.data.assessments?.length ?? 0) > 0) {
        await targetDb.assessments.bulkPut(backup.data.assessments!);
      }
      if ((backup.data.assessmentResults?.length ?? 0) > 0) {
        await targetDb.assessmentResults.bulkPut(backup.data.assessmentResults!);
      }
      if ((backup.data.mistakes?.length ?? 0) > 0) {
        await targetDb.mistakes.bulkPut(backup.data.mistakes!);
      }
      if ((backup.data.scheduleRecommendations?.length ?? 0) > 0) {
        await targetDb.scheduleRecommendations.bulkPut(
          backup.data.scheduleRecommendations!
        );
      }

      await targetDb.curriculumMeta.put(restoredCurriculumMeta);
      if (restoredCurriculumSources.length > 0) {
        await targetDb.curriculumSources.bulkPut(restoredCurriculumSources);
      }
      if ((backup.data.curriculumPendingUpdates?.length ?? 0) > 0) {
        await targetDb.curriculumPendingUpdates.bulkPut(
          backup.data.curriculumPendingUpdates!
        );
      }
      if ((backup.data.curriculumUpdateHistory?.length ?? 0) > 0) {
        await targetDb.curriculumUpdateHistory.bulkPut(
          backup.data.curriculumUpdateHistory!
        );
      }
      if ((backup.data.chapterIdMappings?.length ?? 0) > 0) {
        await targetDb.chapterIdMappings.bulkPut(backup.data.chapterIdMappings!);
      }
      if ((backup.data.dailyAvailability?.length ?? 0) > 0) {
        await targetDb.dailyAvailability.bulkPut(backup.data.dailyAvailability!);
      }
      await targetDb.weeklyAvailability.put(
        backup.data.weeklyAvailability ?? createDefaultWeeklyAvailabilityProfile()
      );
      if ((backup.data.examBlueprints?.length ?? 0) > 0) {
        await targetDb.examBlueprints.bulkPut(backup.data.examBlueprints!);
      }
      if ((backup.data.examDrafts?.length ?? 0) > 0) {
        await targetDb.examDrafts.bulkPut(backup.data.examDrafts!);
      }
      if ((backup.data.pyqPapers?.length ?? 0) > 0) {
        await targetDb.pyqPapers.bulkPut(backup.data.pyqPapers!);
      }
      if ((backup.data.examNotices?.length ?? 0) > 0) {
        await targetDb.examNotices.bulkPut(backup.data.examNotices!);
      }
    }
  );

  const prefs: UserPreferences = {
    dailyGoalMinutes:
      backup.preferences?.dailyGoalMinutes > 0
        ? backup.preferences.dailyGoalMinutes
        : 120,
    streakMinMinutes:
      backup.preferences?.streakMinMinutes && backup.preferences.streakMinMinutes > 0
        ? backup.preferences.streakMinMinutes
        : 25,
    boardExamDate: backup.preferences?.boardExamDate || loadPreferences().boardExamDate,
    darkMode: Boolean(backup.preferences?.darkMode),
  };
  savePreferences(prefs);
  return prefs;
}
