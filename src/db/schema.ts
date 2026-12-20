import Dexie, { type Table } from "dexie";
import { ACADEMIC_YEAR } from "../data/curriculum";
import type {
  AcademicProgressionHistoryRecord,
  AcademicProgressionPolicyRecord,
  AssessmentRecord,
  AssessmentResultRecord,
  ChapterDependencyRecord,
  ChapterIdMappingRecord,
  ChapterRecord,
  CurriculumChangeItem,
  CurriculumMetaRecord,
  CurriculumUpdateHistoryRecord,
  DailyAvailabilityRecord,
  ExamBlueprintRecord,
  ExamDraftRecord,
  ExamEventRecord,
  ExamNoticeRecord,
  MissionRecord,
  MistakeRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  ProgressRecord,
  PyqPaperRecord,
  QuestionAttemptRecord,
  QuestionRecord,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  SourceFetchState,
  StudentProfileRecord,
  StudySessionLog,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  WeeklyAvailabilityProfileRecord,
  XpTransactionRecord,
} from "../types";
import {
  defaultPercentForStatus,
  deriveStatusFromPercent,
  loadPreferences,
} from "../utils/gamification";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../academic/academicProgression";
import { suggestVerifiedDependenciesForChapters } from "../academic/curriculumGraph";
import {
  createInitialCurriculumMeta,
  createInitialSourceFetchStates,
} from "../curriculum/curriculumSyncEngine";
import { createDefaultWeeklyAvailabilityProfile } from "../planner/availabilityEngine";
import { STARTER_LOCAL_QUESTIONS } from "../questions/questionRepository";
import {
  auditStudySessionReferences,
  type SessionIntegrityAudit,
} from "./helpers";

export const CURRENT_SCHEMA_VERSION = 8;
export const CURRENT_BACKUP_VERSION = 8;

export class StudyArcDatabase extends Dexie {
  subjects!: Table<SubjectRecord, SubjectId>;
  chapters!: Table<ChapterRecord, string>;
  missions!: Table<MissionRecord, string>;
  studySessions!: Table<StudySessionLog, string>;
  progress!: Table<ProgressRecord, string>;
  studyTasks!: Table<StudyTaskRecord, string>;
  revisionItems!: Table<RevisionItemRecord, string>;
  xpTransactions!: Table<XpTransactionRecord, string>;
  practiceLogs!: Table<PracticeLogRecord, string>;
  // Phase 4 Adaptive Learning OS tables
  studentProfile!: Table<StudentProfileRecord, string>;
  progressionPolicy!: Table<AcademicProgressionPolicyRecord, string>;
  academicProgressionHistory!: Table<AcademicProgressionHistoryRecord, string>;
  exams!: Table<ExamEventRecord, string>;
  chapterDependencies!: Table<ChapterDependencyRecord, string>;
  prerequisiteUnlocks!: Table<PrerequisiteUnlockRecord, string>;
  questions!: Table<QuestionRecord, string>;
  questionAttempts!: Table<QuestionAttemptRecord, string>;
  assessments!: Table<AssessmentRecord, string>;
  assessmentResults!: Table<AssessmentResultRecord, string>;
  mistakes!: Table<MistakeRecord, string>;
  scheduleRecommendations!: Table<ScheduleRecommendationRecord, string>;
  // Phase 4.1 Self-Updating CBSE Curriculum Intelligence tables
  curriculumMeta!: Table<CurriculumMetaRecord, string>;
  curriculumSources!: Table<SourceFetchState, string>;
  curriculumPendingUpdates!: Table<CurriculumChangeItem, string>;
  curriculumUpdateHistory!: Table<CurriculumUpdateHistoryRecord, string>;
  chapterIdMappings!: Table<ChapterIdMappingRecord, string>;
  // P5 Amendment Personal Availability & Commitment Manager tables
  dailyAvailability!: Table<DailyAvailabilityRecord, string>;
  weeklyAvailability!: Table<WeeklyAvailabilityProfileRecord, string>;
  // Phase 5.0 Examination Intelligence foundation tables
  examBlueprints!: Table<ExamBlueprintRecord, string>;
  examDrafts!: Table<ExamDraftRecord, string>;
  pyqPapers!: Table<PyqPaperRecord, string>;
  examNotices!: Table<ExamNoticeRecord, string>;

  constructor(dbName = "study_arc_db") {
    super(dbName);

    this.version(1).stores({
      subjects: "&id, code, order",
      chapters: "&id, subjectId, status, order",
      missions: "&id, chapterId, subjectId, key, completed",
      studySessions: "&id, subjectId, chapterId, completedAt",
      progress: "&id",
    });

    this.version(2)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
        missions: "&id, chapterId, subjectId, key, completed",
        studySessions: "&id, subjectId, chapterId, completedAt",
        progress: "&id",
      })
      .upgrade(async (tx) => {
        await tx
          .table<SubjectRecord>("subjects")
          .toCollection()
          .modify((subj) => {
            if (!subj.academicYear) subj.academicYear = ACADEMIC_YEAR;
          });
        await tx
          .table<ChapterRecord>("chapters")
          .toCollection()
          .modify((ch) => {
            if (!ch.academicYear) ch.academicYear = ACADEMIC_YEAR;
            if (typeof ch.progressPercent !== "number") {
              ch.progressPercent = defaultPercentForStatus(ch.status ?? "Not Started");
            }
            ch.status = deriveStatusFromPercent(ch.progressPercent);
          });
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 2;
          });
      });

    this.version(3)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
        missions: "&id, chapterId, subjectId, key, completed",
        studySessions: "&id, subjectId, chapterId, completedAt",
        progress: "&id",
      })
      .upgrade(async (tx) => {
        const [chapters, sessions] = await Promise.all([
          tx.table<ChapterRecord>("chapters").toArray(),
          tx.table<StudySessionLog>("studySessions").toArray(),
        ]);
        const audit = auditStudySessionReferences(chapters, sessions);
        if (audit.changed && audit.sessions.length > 0) {
          await tx.table<StudySessionLog>("studySessions").bulkPut(audit.sessions);
        }
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 3;
          });
      });

    this.version(4)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
        missions: "&id, chapterId, subjectId, key, completed",
        studySessions: "&id, subjectId, chapterId, completedAt",
        progress: "&id",
        studyTasks: "&id, subjectId, chapterId, plannedDate, status, priority",
        revisionItems: "&id, subjectId, chapterId, nextDueDate, status",
        xpTransactions: "&id, &sourceKey, sourceType, createdAt",
        practiceLogs: "&id, subjectId, chapterId, recordedAt",
      })
      .upgrade(async (tx) => {
        const [prog, missions] = await Promise.all([
          tx.table<ProgressRecord>("progress").get("main"),
          tx.table<MissionRecord>("missions").toArray(),
        ]);

        const txTable = tx.table<XpTransactionRecord>("xpTransactions");
        const existingTxCount = await txTable.count();
        if (existingTxCount === 0) {
          const now = new Date().toISOString();
          const seedTx: XpTransactionRecord[] = [];
          if (prog && prog.xp > 0) {
            seedTx.push({
              id: "tx-legacy-baseline",
              sourceKey: "legacy:phase2_baseline",
              sourceType: "legacy_baseline",
              amount: prog.xp,
              label: "Historical Study Balance",
              detail: "Migrated from Study Arc schema v3",
              createdAt: prog.updatedAt || now,
            });
          }
          for (const m of missions) {
            if (m.completed) {
              seedTx.push({
                id: `tx-legacy-mission-${m.id}`,
                sourceKey: `mission:${m.id}`,
                sourceType: "chapter_mission",
                amount: 0,
                label: m.title,
                detail: "Completed prior to Phase 3 ledger migration",
                createdAt: m.completedAt || now,
              });
            }
          }
          if (seedTx.length > 0) {
            await txTable.bulkPut(seedTx);
          }
        }

        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 4;
            if (typeof p.longestStreakDays !== "number") {
              p.longestStreakDays = p.streakDays ?? 0;
            }
          });
      });

    this.version(5)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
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
      })
      .upgrade(async (tx) => {
        const profileTable = tx.table<StudentProfileRecord>("studentProfile");
        const existingProfile = await profileTable.get("main");
        if (!existingProfile) {
          const prefs = typeof localStorage !== "undefined" ? loadPreferences() : null;
          await profileTable.put(
            createDefaultStudentProfile(prefs?.dailyGoalMinutes ?? 120)
          );
        }

        const policyTable = tx.table<AcademicProgressionPolicyRecord>("progressionPolicy");
        const existingPolicy = await policyTable.get("default");
        if (!existingPolicy) {
          await policyTable.put(createDefaultProgressionPolicy());
        }

        const qTable = tx.table<QuestionRecord>("questions");
        if ((await qTable.count()) === 0) {
          await qTable.bulkPut(STARTER_LOCAL_QUESTIONS);
        }

        const [chapters, existingDeps] = await Promise.all([
          tx.table<ChapterRecord>("chapters").toArray(),
          tx.table<ChapterDependencyRecord>("chapterDependencies").toArray(),
        ]);
        const suggested = suggestVerifiedDependenciesForChapters(chapters, existingDeps);
        if (suggested.length > 0) {
          await tx.table<ChapterDependencyRecord>("chapterDependencies").bulkPut(suggested);
        }

        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 5;
          });
      });

    this.version(6)
      .stores({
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
      })
      .upgrade(async (tx) => {
        const metaTable = tx.table<CurriculumMetaRecord>("curriculumMeta");
        if (!(await metaTable.get("main"))) {
          await metaTable.put(createInitialCurriculumMeta());
        }
        const sourcesTable = tx.table<SourceFetchState>("curriculumSources");
        if ((await sourcesTable.count()) === 0) {
          await sourcesTable.bulkPut(createInitialSourceFetchStates());
        }
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 6;
          });
      });

    this.version(7)
      .stores({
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
      })
      .upgrade(async (tx) => {
        const weeklyTable = tx.table<WeeklyAvailabilityProfileRecord>("weeklyAvailability");
        if (!(await weeklyTable.get("main"))) {
          await weeklyTable.put(createDefaultWeeklyAvailabilityProfile());
        }
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 7;
          });
      });

    this.version(8)
      .stores({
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
        examBlueprints: "&id, kind, subjectId, status, scheduledDate, createdAt",
        examDrafts: "&assessmentId, updatedAt",
        pyqPapers: "&id, subjectId, year, paperSet, verificationStatus, academicYear",
        examNotices: "&id, sourceId, relevance, verificationStatus, publishedDate, fetchedAt",
      })
      .upgrade(async (tx) => {
        // Purely additive upgrade: preserve all v7 user data, XP, progression,
        // availability, assessments, questions, and curriculum untouched.
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 8;
          });
      });
  }
}

export const db = new StudyArcDatabase();

export const CLEARED_USER_STORE_NAMES = [
  "studySessions",
  "studyTasks",
  "revisionItems",
  "xpTransactions",
  "practiceLogs",
  "academicProgressionHistory",
  "exams",
  "prerequisiteUnlocks",
  "questionAttempts",
  "assessments",
  "assessmentResults",
  "mistakes",
  "scheduleRecommendations",
  "curriculumPendingUpdates",
  "curriculumUpdateHistory",
  "chapterIdMappings",
  "dailyAvailability",
  "examBlueprints",
  "examDrafts",
  "pyqPapers",
] as const;

export const ALL_STUDY_ARC_STORE_NAMES = [
  "subjects",
  "chapters",
  "missions",
  "studySessions",
  "progress",
  "studyTasks",
  "revisionItems",
  "xpTransactions",
  "practiceLogs",
  "studentProfile",
  "progressionPolicy",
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
  "curriculumMeta",
  "curriculumSources",
  "curriculumPendingUpdates",
  "curriculumUpdateHistory",
  "chapterIdMappings",
  "dailyAvailability",
  "weeklyAvailability",
  "examBlueprints",
  "examDrafts",
  "pyqPapers",
  "examNotices",
] as const;

export type StudyArcStoreName = (typeof ALL_STUDY_ARC_STORE_NAMES)[number];
export type ClearedUserStoreName = (typeof CLEARED_USER_STORE_NAMES)[number];

export const BACKUP_SINGLETON_KEYS: Partial<Record<StudyArcStoreName, string>> = {
  progress: "main",
  studentProfile: "main",
  progressionPolicy: "default",
  curriculumMeta: "main",
  weeklyAvailability: "main",
};

export async function reconcileStudySessionsInDb(
  targetDb: StudyArcDatabase = db
): Promise<SessionIntegrityAudit> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.studySessions],
    async () => {
      const [chapters, sessions] = await Promise.all([
        targetDb.chapters.toArray(),
        targetDb.studySessions.toArray(),
      ]);
      const audit = auditStudySessionReferences(chapters, sessions);
      if (audit.changed && audit.sessions.length > 0) {
        await targetDb.studySessions.bulkPut(audit.sessions);
      }
      return audit;
    }
  );
}
