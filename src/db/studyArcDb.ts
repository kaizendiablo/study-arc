/**
 * Compatibility entry point for STUDY ARC's Dexie database layer.
 *
 * Domain modules live under `src/db/`:
 * - `helpers.ts`       — constants, validators, ID generator, session audit/reconcile, builders
 * - `schema.ts`        — StudyArcDatabase class, Dexie v1–v7 migrations, `db`, store name constants
 * - `xp.ts`            — XP ledger, streak/goal sync, mission toggling, focus session logging
 * - `bootstrap.ts`     — database initialization & startup lock helpers
 * - `tasks.ts`         — study task CRUD, reversible XP completion accounting, review flags
 * - `availability.ts`  — daily/weekly availability, schedule recommendations, approval/reschedule
 * - `curriculum.ts`    — chapter CRUD and CBSE curriculum manifest sync/approval/rejection
 * - `academic.ts`      — revisions, practice logs, profile, progression, exams, graph, question forge
 * - `backup.ts`        — complete reset and v1–v7 backup export/validation/import
 */

export {
  UNAVAILABLE_CHAPTER_ID,
  isValidIsoCalendarDate,
  sanitizePlannedMinutes,
  auditStudySessionReferences,
  reconcileStudySessions,
  createMissionsForChapter,
  type SessionIntegrityAudit,
} from "./helpers";

export {
  StudyArcDatabase,
  db,
  CLEARED_USER_STORE_NAMES,
  ALL_STUDY_ARC_STORE_NAMES,
  reconcileStudySessionsInDb,
} from "./schema";

export { toggleMission, logStudySession } from "./xp";

export { initializeStudyDatabase } from "./bootstrap";

export {
  createStudyTask,
  updateStudyTask,
  toggleStudyTaskComplete,
  deleteStudyTask,
  clearTaskCurriculumReviewFlag,
} from "./tasks";

export {
  saveScheduleRecommendation,
  approveScheduleRecommendationBlocks,
  saveDailyAvailability,
  deleteDailyAvailabilityOverride,
  saveWeeklyAvailabilityProfile,
  dismissScheduleRecommendation,
} from "./availability";

export {
  createChapter,
  updateChapter,
  deleteChapter,
  syncCurriculumFromManifest,
  approveCurriculumUpdate,
  rejectCurriculumUpdate,
  recordCurriculumCheckState,
  type CurriculumSyncOutcome,
} from "./curriculum";

export {
  scheduleChapterRevision,
  completeRevisionItem,
  rescheduleRevisionItem,
  deleteRevisionItem,
  logChapterPractice,
  updateStudentProfile,
  updateProgressionPolicy,
  recordProgressionTransitionIfChanged,
  createExamEvent,
  deleteExamEvent,
  addChapterDependency,
  deleteChapterDependency,
  syncSuggestedDependencies,
  recordPrerequisiteUnlock,
  saveQuestionsToBank,
  createManualQuestion,
  toggleQuestionBookmark,
  saveAssessmentOutcome,
  markMistakeCorrected,
} from "./academic";

export {
  resetDatabaseToCleanPlaceholders,
  performCompleteApplicationReset,
  exportBackupData,
  validateBackupPayload,
  importBackupData,
  type CompleteResetResult,
} from "./backup";
