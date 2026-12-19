import Dexie, { type Table } from "dexie";
import {
  ACADEMIC_YEAR,
  SUBJECTS,
  buildPlaceholderChapters,
  getSubjectById,
  isValidSubjectId,
} from "../data/curriculum";
import type {
  AcademicLevelNumber,
  AcademicLevelTitle,
  AcademicProgressionHistoryRecord,
  AcademicProgressionPolicyRecord,
  AssessmentRecord,
  AssessmentResultRecord,
  ChapterDependencyRecord,
  ChapterIdMappingRecord,
  ChapterRecord,
  ChapterReferenceStatus,
  ChapterStatus,
  CurriculumChangeItem,
  CurriculumManifest,
  CurriculumMetaRecord,
  CurriculumUpdateHistoryRecord,
  DailyAvailabilityRecord,
  DependencyStrength,
  ExamEventRecord,
  FocusMode,
  MissionKey,
  MissionRecord,
  MistakeRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  ProgressRecord,
  ProposedScheduleBlock,
  QuestionAttemptRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  SourceFetchState,
  StudentProfileRecord,
  StudyArcBackup,
  StudySessionLog,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  TaskPriority,
  UserPreferences,
  WeeklyAvailabilityProfileRecord,
  XpSourceType,
  XpTransactionRecord,
} from "../types";
import {
  LEGACY_STORAGE_KEY,
  MILESTONE_LABELS,
  MILESTONE_XP,
  defaultPercentForStatus,
  deriveStatusFromPercent,
  getDefaultPreferences,
  getTodayIso,
  loadPreferences,
  resetStoredPreferences,
  savePreferences,
  toLocalIsoDate,
} from "../utils/gamification";
import {
  REWARD_RULES,
  calculateFocusSessionXp,
  calculateTaskCompletionXp,
} from "../utils/xpEngine";
import {
  calculateStudyStreak,
  getWeeklyFocusMinutes,
} from "../utils/streakEngine";
import {
  advanceRevisionOnCompletion,
  buildNewRevisionItem,
} from "../utils/revisionEngine";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../academic/academicProgression";
import {
  suggestVerifiedDependenciesForChapters,
  wouldCreateDependencyCycle,
} from "../academic/curriculumGraph";
import {
  buildChapterRecordFromExtracted,
  buildDefaultMissionsForNewChapter,
  computeCurriculumSyncPlan,
  createInitialCurriculumMeta,
  createInitialSourceFetchStates,
} from "../curriculum/curriculumSyncEngine";
import {
  DEFAULT_MANIFEST_PATH,
  setConfiguredManifestUrl,
} from "../curriculum/manifestClient";
import { createDefaultWeeklyAvailabilityProfile } from "../planner/availabilityEngine";
import { STARTER_LOCAL_QUESTIONS } from "../questions/questionRepository";

export const UNAVAILABLE_CHAPTER_ID = "unavailable";

const VALID_STATUSES: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

const VALID_MISSION_KEYS: MissionKey[] = ["concepts", "ncert", "pyqs"];
const VALID_CHAPTER_REF_STATUSES: ChapterReferenceStatus[] = [
  "linked",
  "unavailable",
];
const VALID_TASK_PRIORITIES: TaskPriority[] = ["Low", "Medium", "High"];

export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function sanitizePlannedMinutes(value: unknown, fallback = 25): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(240, Math.max(5, Math.round(value)));
}

let txSeqCounter = 0;
function nextUniqueTxId(prefix = "tx"): string {
  txSeqCounter += 1;
  return `${prefix}-${Date.now()}-${txSeqCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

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
  }
}

export const db = new StudyArcDatabase();

export interface SessionIntegrityAudit {
  sessions: StudySessionLog[];
  total: number;
  linked: number;
  relinked: number;
  unavailable: number;
  changed: boolean;
}

export function auditStudySessionReferences(
  chapters: ChapterRecord[],
  sessions: StudySessionLog[]
): SessionIntegrityAudit {
  const chaptersById = new Map<string, ChapterRecord>();
  const chaptersBySubjectAndTitle = new Map<string, ChapterRecord[]>();

  for (const ch of chapters) {
    chaptersById.set(ch.id, ch);
    const normalizedTitle = ch.title.trim().toLowerCase();
    if (normalizedTitle.length > 0) {
      const key = `${ch.subjectId}::${normalizedTitle}`;
      const list = chaptersBySubjectAndTitle.get(key) ?? [];
      list.push(ch);
      chaptersBySubjectAndTitle.set(key, list);
    }
  }

  let linked = 0;
  let relinked = 0;
  let unavailable = 0;
  let changed = false;

  const reconciled = sessions.map((session): StudySessionLog => {
    const byId = chaptersById.get(session.chapterId);
    if (byId && byId.subjectId === session.subjectId) {
      linked += 1;
      if (session.chapterReferenceStatus !== "linked") {
        changed = true;
        return { ...session, chapterReferenceStatus: "linked" };
      }
      return session;
    }

    const canAttemptTitleMatch =
      session.chapterId !== UNAVAILABLE_CHAPTER_ID &&
      session.chapterReferenceStatus !== "unavailable";
    const normalizedTitle = session.chapterTitle.trim().toLowerCase();

    if (canAttemptTitleMatch && normalizedTitle.length > 0) {
      const candidates =
        chaptersBySubjectAndTitle.get(`${session.subjectId}::${normalizedTitle}`) ??
        [];
      if (candidates.length === 1) {
        const match = candidates[0];
        relinked += 1;
        changed = true;
        return {
          ...session,
          chapterId: match.id,
          chapterTitle: match.title,
          chapterReferenceStatus: "linked",
        };
      }
    }

    unavailable += 1;
    if (
      session.chapterId !== UNAVAILABLE_CHAPTER_ID ||
      session.chapterReferenceStatus !== "unavailable"
    ) {
      changed = true;
      return {
        ...session,
        chapterId: UNAVAILABLE_CHAPTER_ID,
        chapterReferenceStatus: "unavailable",
      };
    }
    return session;
  });

  return {
    sessions: reconciled,
    total: sessions.length,
    linked,
    relinked,
    unavailable,
    changed,
  };
}

export function reconcileStudySessions(
  chapters: ChapterRecord[],
  sessions: StudySessionLog[]
): StudySessionLog[] {
  return auditStudySessionReferences(chapters, sessions).sessions;
}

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

export function createMissionsForChapter(
  chapter: Pick<ChapterRecord, "id" | "subjectId">,
  initialCompleted?: Partial<Record<MissionKey, boolean>>
): MissionRecord[] {
  const now = new Date().toISOString();
  return VALID_MISSION_KEYS.map((key) => {
    const done = Boolean(initialCompleted?.[key]);
    return {
      id: `${chapter.id}::${key}`,
      chapterId: chapter.id,
      subjectId: chapter.subjectId,
      key,
      title: MILESTONE_LABELS[key],
      xp: MILESTONE_XP[key],
      completed: done,
      completedAt: done ? now : null,
    };
  });
}

function createEmptyProgressRecord(): ProgressRecord {
  return {
    id: "main",
    xp: 0,
    streakDays: 0,
    longestStreakDays: 0,
    lastStudyDate: null,
    schemaVersion: 7,
    activities: [],
    updatedAt: new Date().toISOString(),
  };
}

async function grantUniqueXpInTx(
  targetDb: StudyArcDatabase,
  params: {
    sourceKey: string;
    sourceType: XpSourceType;
    amount: number;
    label: string;
    detail: string;
    timestamp?: string;
  }
): Promise<{ awarded: boolean; amount: number; transaction?: XpTransactionRecord }> {
  const safeAmount = Math.max(0, Math.round(params.amount));
  if (safeAmount <= 0) return { awarded: false, amount: 0 };

  const existing = await targetDb.xpTransactions
    .where("sourceKey")
    .equals(params.sourceKey)
    .first();
  if (existing) {
    return { awarded: false, amount: 0, transaction: existing };
  }

  const createdAt = params.timestamp ?? new Date().toISOString();
  const txRecord: XpTransactionRecord = {
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceKey: params.sourceKey,
    sourceType: params.sourceType,
    amount: safeAmount,
    label: params.label,
    detail: params.detail,
    createdAt,
  };
  await targetDb.xpTransactions.put(txRecord);

  const prog = (await targetDb.progress.get("main")) ?? createEmptyProgressRecord();
  await targetDb.progress.put({
    ...prog,
    xp: prog.xp + safeAmount,
    activities: [
      {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: params.label,
        detail: params.detail,
        xp: safeAmount,
        timestamp: createdAt,
      },
      ...prog.activities,
    ].slice(0, 40),
    updatedAt: new Date().toISOString(),
  });

  return { awarded: true, amount: safeAmount, transaction: txRecord };
}

async function syncStreakAndGoalsInTx(
  targetDb: StudyArcDatabase,
  preferencesOverride?: UserPreferences,
  todayIsoOverride?: string
): Promise<void> {
  const prefs = preferencesOverride ?? loadPreferences();
  const todayIso = todayIsoOverride ?? getTodayIso();
  const [sessions, prog] = await Promise.all([
    targetDb.studySessions.toArray(),
    targetDb.progress.get("main"),
  ]);

  const currentProg = prog ?? createEmptyProgressRecord();
  const streak = calculateStudyStreak({
    sessions,
    minDailyMinutes: prefs.streakMinMinutes ?? 25,
    todayIso,
    previousLongestStreak: currentProg.longestStreakDays ?? currentProg.streakDays,
  });

  await targetDb.progress.put({
    ...currentProg,
    streakDays: streak.currentStreak,
    longestStreakDays: streak.longestStreak,
    lastStudyDate: streak.lastQualifiedDate ?? currentProg.lastStudyDate,
    updatedAt: new Date().toISOString(),
  });

  if (streak.todayMinutes >= prefs.dailyGoalMinutes) {
    await grantUniqueXpInTx(targetDb, {
      sourceKey: `daily_goal:${todayIso}`,
      sourceType: "daily_goal",
      amount: REWARD_RULES.dailyStudyGoalXp,
      label: "Daily Study Goal Complete",
      detail: `${streak.todayMinutes}/${prefs.dailyGoalMinutes}m on ${todayIso}`,
    });
  }

  const weekly = getWeeklyFocusMinutes(sessions, todayIso);
  const weeklyTarget =
    prefs.dailyGoalMinutes * REWARD_RULES.weeklyGoalDaysMultiplier;
  if (weekly.totalMinutes >= weeklyTarget) {
    await grantUniqueXpInTx(targetDb, {
      sourceKey: `weekly_goal:${weekly.weekStartIso}`,
      sourceType: "weekly_goal",
      amount: REWARD_RULES.weeklyStudyGoalXp,
      label: "Weekly Study Goal Complete",
      detail: `${weekly.totalMinutes}/${weeklyTarget}m (Week of ${weekly.weekStartIso})`,
    });
  }
}

let initPromise: Promise<void> | null = null;

export function initializeStudyDatabase(targetDb: StudyArcDatabase = db): Promise<void> {
  if (targetDb === db && initPromise) return initPromise;

  const run = async () => {
    await targetDb.open();
    const existingSubjects = await targetDb.subjects.count();
    if (existingSubjects > 0) {
      // Ensure main progress & Phase 4 defaults exist even if interrupted previously
      const [prog, existingProfile, existingPolicy, questionCount, currMeta, currSourcesCount, weeklyAvail] =
        await Promise.all([
          targetDb.progress.get("main"),
          targetDb.studentProfile.get("main"),
          targetDb.progressionPolicy.get("default"),
          targetDb.questions.count(),
          targetDb.curriculumMeta.get("main"),
          targetDb.curriculumSources.count(),
          targetDb.weeklyAvailability.get("main"),
        ]);
      if (!prog) {
        await targetDb.progress.put(createEmptyProgressRecord());
      } else if ((prog.schemaVersion ?? 0) < 7) {
        await targetDb.progress.put({
          ...prog,
          schemaVersion: 7,
          longestStreakDays: prog.longestStreakDays ?? prog.streakDays ?? 0,
          updatedAt: new Date().toISOString(),
        });
      }
      if (!existingProfile) {
        const prefs = loadPreferences();
        await targetDb.studentProfile.put(
          createDefaultStudentProfile(prefs.dailyGoalMinutes || 120)
        );
      }
      if (!existingPolicy) {
        await targetDb.progressionPolicy.put(createDefaultProgressionPolicy());
      }
      if (questionCount === 0) {
        await targetDb.questions.bulkPut(STARTER_LOCAL_QUESTIONS);
      }
      if (!currMeta) {
        await targetDb.curriculumMeta.put(createInitialCurriculumMeta());
      }
      if (currSourcesCount === 0) {
        await targetDb.curriculumSources.bulkPut(createInitialSourceFetchStates());
      }
      if (!weeklyAvail) {
        await targetDb.weeklyAvailability.put(createDefaultWeeklyAvailabilityProfile());
      }

      await reconcileStudySessionsInDb(targetDb);
      await targetDb.transaction(
        "rw",
        [targetDb.studySessions, targetDb.xpTransactions, targetDb.progress],
        async () => {
          await syncStreakAndGoalsInTx(targetDb);
        }
      );
      return;
    }

    // Check if user had non-demo progress in legacy localStorage
    let legacyData: {
      xp?: number;
      streakDays?: number;
      lastStudyDate?: string | null;
      dailyGoalMinutes?: number;
      boardExamDate?: string;
      darkMode?: boolean;
      isDemoSeeded?: boolean;
      progress?: Record<string, { concepts?: boolean; ncert?: boolean; pyqs?: boolean }>;
      sessions?: StudySessionLog[];
      activities?: ProgressRecord["activities"];
    } | null = null;

    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          // Migrate user preferences to lightweight prefs key
          const prefs = loadPreferences();
          savePreferences({
            dailyGoalMinutes:
              typeof parsed.dailyGoalMinutes === "number"
                ? parsed.dailyGoalMinutes
                : prefs.dailyGoalMinutes,
            boardExamDate:
              typeof parsed.boardExamDate === "string" && parsed.boardExamDate
                ? parsed.boardExamDate
                : prefs.boardExamDate,
            darkMode:
              typeof parsed.darkMode === "boolean" ? parsed.darkMode : prefs.darkMode,
          });
          // Only preserve user progress if they had customized beyond seeded demo state
          if (parsed && parsed.isDemoSeeded === false && (parsed.xp > 0 || (parsed.sessions?.length ?? 0) > 0)) {
            legacyData = parsed;
          }
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        }
      } catch {
        // Ignore malformed legacy localStorage
      }
    }

    const placeholders = buildPlaceholderChapters();
    const missions: MissionRecord[] = [];
    for (const ch of placeholders) {
      missions.push(...createMissionsForChapter(ch));
    }

    const initialProgress: ProgressRecord = legacyData
      ? {
          id: "main",
          xp: Math.max(0, Number(legacyData.xp) || 0),
          streakDays: Math.max(0, Number(legacyData.streakDays) || 0),
          longestStreakDays: Math.max(0, Number(legacyData.streakDays) || 0),
          lastStudyDate: legacyData.lastStudyDate ?? null,
          schemaVersion: 7,
          activities: Array.isArray(legacyData.activities) ? legacyData.activities.slice(0, 40) : [],
          updatedAt: new Date().toISOString(),
        }
      : createEmptyProgressRecord();

    const rawInitialSessions: StudySessionLog[] = legacyData?.sessions
      ? legacyData.sessions.filter(
          (s) => s && typeof s.id === "string" && isValidSubjectId(s.subjectId)
        )
      : [];
    const initialSessions = reconcileStudySessions(placeholders, rawInitialSessions);
    const prefsForInit = loadPreferences();

    await targetDb.transaction(
      "rw",
      [
        targetDb.subjects,
        targetDb.chapters,
        targetDb.missions,
        targetDb.studySessions,
        targetDb.progress,
        targetDb.xpTransactions,
        targetDb.studentProfile,
        targetDb.progressionPolicy,
        targetDb.questions,
        targetDb.curriculumMeta,
        targetDb.curriculumSources,
        targetDb.weeklyAvailability,
      ],
      async () => {
        await targetDb.subjects.bulkPut(SUBJECTS);
        await targetDb.chapters.bulkPut(placeholders);
        await targetDb.missions.bulkPut(missions);
        if (initialSessions.length > 0) {
          await targetDb.studySessions.bulkPut(initialSessions);
        }
        await targetDb.progress.put(initialProgress);
        if (initialProgress.xp > 0) {
          await targetDb.xpTransactions.put({
            id: "tx-legacy-baseline",
            sourceKey: "legacy:phase2_baseline",
            sourceType: "legacy_baseline",
            amount: initialProgress.xp,
            label: "Historical Study Balance",
            detail: "Migrated from local storage",
            createdAt: new Date().toISOString(),
          });
        }
        await targetDb.studentProfile.put(
          createDefaultStudentProfile(prefsForInit.dailyGoalMinutes || 120)
        );
        await targetDb.progressionPolicy.put(createDefaultProgressionPolicy());
        await targetDb.questions.bulkPut(STARTER_LOCAL_QUESTIONS);
        await targetDb.curriculumMeta.put(createInitialCurriculumMeta());
        await targetDb.curriculumSources.bulkPut(createInitialSourceFetchStates());
        await targetDb.weeklyAvailability.put(createDefaultWeeklyAvailabilityProfile());
      }
    );
  };

  const promise = run().catch((err) => {
    if (targetDb === db) initPromise = null;
    throw err;
  });

  if (targetDb === db) {
    initPromise = promise;
  }
  return promise;
}

export async function createChapter(
  input: {
    subjectId: SubjectId;
    unit: string;
    title: string;
    status?: ChapterStatus;
    progressPercent?: number;
    marksWeight?: number;
    notes?: string;
    keyTopics?: string[];
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterRecord> {
  const existing = await targetDb.chapters
    .where("subjectId")
    .equals(input.subjectId)
    .toArray();
  const maxOrder = existing.reduce((max, c) => Math.max(max, c.order), 0);

  const resolvedPercent =
    typeof input.progressPercent === "number"
      ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
      : defaultPercentForStatus(input.status ?? "Not Started");
  const resolvedStatus =
    input.status && input.progressPercent === undefined
      ? input.status
      : deriveStatusFromPercent(resolvedPercent);

  const chapter: ChapterRecord = {
    id: `ch-${input.subjectId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subjectId: input.subjectId,
    unit: input.unit.trim() || "Unit 01",
    title: input.title.trim(),
    status: resolvedStatus,
    progressPercent: resolvedPercent,
    notes: input.notes?.trim() ?? "",
    marksWeight: Math.max(0, Number(input.marksWeight) || 0),
    keyTopics:
      input.keyTopics && input.keyTopics.length > 0
        ? input.keyTopics
        : ["User-defined chapter"],
    isPlaceholder: false,
    originType: "user_added",
    academicYear: ACADEMIC_YEAR,
    order: maxOrder + 1,
    updatedAt: new Date().toISOString(),
  };

  const missions = createMissionsForChapter(chapter, {
    concepts: resolvedPercent >= 33,
    ncert: resolvedPercent >= 67,
    pyqs: resolvedPercent >= 100,
  });

  await targetDb.transaction("rw", [targetDb.chapters, targetDb.missions], async () => {
    await targetDb.chapters.put(chapter);
    await targetDb.missions.bulkPut(missions);
  });

  return chapter;
}

export async function updateChapter(
  chapterId: string,
  patch: {
    unit?: string;
    title?: string;
    status?: ChapterStatus;
    progressPercent?: number;
    marksWeight?: number;
    notes?: string;
    isPlaceholder?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterRecord | undefined> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.missions],
    async () => {
      const current = await targetDb.chapters.get(chapterId);
      if (!current) return undefined;

      let nextPercent = current.progressPercent;
      let nextStatus = current.status;

      if (typeof patch.progressPercent === "number") {
        nextPercent = Math.max(0, Math.min(100, Math.round(patch.progressPercent)));
        nextStatus = deriveStatusFromPercent(nextPercent);
      } else if (patch.status && patch.status !== current.status) {
        nextStatus = patch.status;
        nextPercent = defaultPercentForStatus(patch.status);
      }

      const updated: ChapterRecord = {
        ...current,
        unit: patch.unit !== undefined ? patch.unit.trim() || current.unit : current.unit,
        title:
          patch.title !== undefined ? patch.title.trim() || current.title : current.title,
        marksWeight:
          patch.marksWeight !== undefined
            ? Math.max(0, Number(patch.marksWeight) || 0)
            : current.marksWeight,
        notes: patch.notes !== undefined ? patch.notes : current.notes,
        isPlaceholder:
          patch.isPlaceholder !== undefined
            ? patch.isPlaceholder
            : patch.title !== undefined && patch.title.trim() !== current.title
              ? false
              : current.isPlaceholder,
        status: nextStatus,
        progressPercent: nextPercent,
        updatedAt: new Date().toISOString(),
      };

      await targetDb.chapters.put(updated);
      return updated;
    }
  );
}

export async function deleteChapter(
  chapterId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.missions,
      targetDb.studySessions,
      targetDb.studyTasks,
      targetDb.revisionItems,
      targetDb.chapterDependencies,
      targetDb.prerequisiteUnlocks,
    ],
    async () => {
      await targetDb.chapters.delete(chapterId);
      await targetDb.missions.where("chapterId").equals(chapterId).delete();
      await targetDb.chapterDependencies
        .filter((d) => d.chapterId === chapterId || d.prerequisiteChapterId === chapterId)
        .delete();
      await targetDb.prerequisiteUnlocks
        .filter((u) => u.chapterId === chapterId || u.prerequisiteChapterId === chapterId)
        .delete();

      const [affectedSessions, affectedTasks, affectedRevisions] = await Promise.all([
        targetDb.studySessions.where("chapterId").equals(chapterId).toArray(),
        targetDb.studyTasks.where("chapterId").equals(chapterId).toArray(),
        targetDb.revisionItems.where("chapterId").equals(chapterId).toArray(),
      ]);

      if (affectedSessions.length > 0) {
        await targetDb.studySessions.bulkPut(
          affectedSessions.map((session) => ({
            ...session,
            chapterId: UNAVAILABLE_CHAPTER_ID,
            chapterReferenceStatus: "unavailable",
          }))
        );
      }
      if (affectedTasks.length > 0) {
        await targetDb.studyTasks.bulkPut(
          affectedTasks.map((task) => ({
            ...task,
            chapterId: UNAVAILABLE_CHAPTER_ID,
            chapterReferenceStatus: "unavailable",
            updatedAt: new Date().toISOString(),
          }))
        );
      }
      if (affectedRevisions.length > 0) {
        await targetDb.revisionItems.bulkPut(
          affectedRevisions.map((rev) => ({
            ...rev,
            chapterId: UNAVAILABLE_CHAPTER_ID,
            chapterReferenceStatus: "unavailable",
            updatedAt: new Date().toISOString(),
          }))
        );
      }
    }
  );
}

export async function toggleMission(
  missionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [targetDb.missions, targetDb.chapters, targetDb.progress, targetDb.xpTransactions],
    async () => {
      const mission = await targetDb.missions.get(missionId);
      if (!mission) return;

      const nextCompleted = !mission.completed;
      const updatedMission: MissionRecord = {
        ...mission,
        completed: nextCompleted,
        completedAt: nextCompleted ? new Date().toISOString() : null,
      };
      await targetDb.missions.put(updatedMission);

      const chapterMissions = await targetDb.missions
        .where("chapterId")
        .equals(mission.chapterId)
        .toArray();
      const totalMissions = chapterMissions.length || 3;
      const doneMissions = chapterMissions.filter((m) => m.completed).length;
      const nextPercent = Math.round((doneMissions / totalMissions) * 100);
      const nextStatus = deriveStatusFromPercent(nextPercent);

      const chapter = await targetDb.chapters.get(mission.chapterId);
      if (chapter) {
        await targetDb.chapters.put({
          ...chapter,
          progressPercent: nextPercent,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        });
      }

      if (nextCompleted) {
        const subj = getSubjectById(mission.subjectId);
        await grantUniqueXpInTx(targetDb, {
          sourceKey: `mission:${mission.id}`,
          sourceType: "chapter_mission",
          amount: mission.xp,
          label: `${subj.shortName} · ${mission.title}`,
          detail: chapter?.title ?? mission.chapterId,
        });
      }
    }
  );
}

export async function logStudySession(
  payload: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    minutes: number;
    plannedMinutes?: number;
    mode?: Exclude<FocusMode, "short_break" | "long_break">;
    notes: string;
    sessionKey?: string;
    completedAt?: string;
  },
  preferencesOverride?: UserPreferences,
  targetDb: StudyArcDatabase = db
): Promise<StudySessionLog | null> {
  const actualMinutes = Math.round(payload.minutes);
  // Only completed focus blocks (>= 1 full minute) count toward stats and XP
  if (!Number.isFinite(actualMinutes) || actualMinutes < 1) {
    return null;
  }

  const earnedXp = calculateFocusSessionXp({
    minutes: actualMinutes,
    mode: payload.mode,
  });
  const completedAt = payload.completedAt ?? new Date().toISOString();
  const sessionId =
    payload.sessionKey ??
    `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let createdSession: StudySessionLog | null = null;

  await targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.studySessions,
      targetDb.progress,
      targetDb.xpTransactions,
    ],
    async () => {
      // Idempotency guard if same sessionKey is submitted twice
      const existingSess = await targetDb.studySessions.get(sessionId);
      if (existingSess) {
        createdSession = existingSess;
        return;
      }

      const chapter = await targetDb.chapters.get(payload.chapterId);
      const isLinked = Boolean(chapter && chapter.subjectId === payload.subjectId);
      const resolvedTitle =
        isLinked && chapter ? chapter.title : payload.chapterTitle;

      createdSession = {
        id: sessionId,
        subjectId: payload.subjectId,
        chapterId: isLinked && chapter ? chapter.id : UNAVAILABLE_CHAPTER_ID,
        chapterTitle: resolvedTitle,
        chapterReferenceStatus: isLinked ? "linked" : "unavailable",
        mode: payload.mode ?? "custom",
        plannedMinutes: payload.plannedMinutes ?? actualMinutes,
        minutes: actualMinutes,
        xpEarned: earnedXp,
        notes: payload.notes,
        completedAt,
      };

      await targetDb.studySessions.put(createdSession);
      const subj = getSubjectById(payload.subjectId);
      await grantUniqueXpInTx(targetDb, {
        sourceKey: `session:${sessionId}`,
        sourceType: "focus_session",
        amount: earnedXp,
        label: `Focus Block · ${subj.shortName}`,
        detail: `${actualMinutes}m · ${resolvedTitle}`,
        timestamp: completedAt,
      });

      const resolvedDay = payload.completedAt
        ? toLocalIsoDate(payload.completedAt) || undefined
        : undefined;
      await syncStreakAndGoalsInTx(
        targetDb,
        preferencesOverride,
        resolvedDay
      );
    }
  );

  return createdSession;
}

// ============================================================
// MODULE 1 — DAILY STUDY PLANNER CRUD
// ============================================================

export async function createStudyTask(
  input: {
    title: string;
    subjectId: SubjectId;
    chapterId: string;
    plannedDate: string;
    plannedMinutes: number;
    priority: TaskPriority;
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<StudyTaskRecord> {
  const trimmedTitle = input.title.trim();
  if (!trimmedTitle) {
    throw new Error("Study task title is required.");
  }

  const now = new Date().toISOString();
  let task!: StudyTaskRecord;

  await targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.studyTasks],
    async () => {
      const chapter = input.chapterId
        ? await targetDb.chapters.get(input.chapterId)
        : undefined;
      const isLinked = Boolean(chapter && chapter.subjectId === input.subjectId);
      task = {
        id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmedTitle,
        subjectId: input.subjectId,
        chapterId: isLinked && chapter ? chapter.id : UNAVAILABLE_CHAPTER_ID,
        chapterTitle:
          isLinked && chapter
            ? chapter.title
            : getSubjectById(input.subjectId).name,
        chapterReferenceStatus: isLinked ? "linked" : "unavailable",
        plannedDate: isValidIsoCalendarDate(input.plannedDate)
          ? input.plannedDate.trim()
          : getTodayIso(),
        plannedMinutes: sanitizePlannedMinutes(input.plannedMinutes, 25),
        priority: input.priority,
        status: "pending",
        notes: input.notes?.trim() ?? "",
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await targetDb.studyTasks.put(task);
    }
  );

  return task;
}

export async function updateStudyTask(
  taskId: string,
  patch: {
    title?: string;
    subjectId?: SubjectId;
    chapterId?: string;
    plannedDate?: string;
    plannedMinutes?: number;
    priority?: TaskPriority;
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<StudyTaskRecord | undefined> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.studyTasks],
    async () => {
      const current = await targetDb.studyTasks.get(taskId);
      if (!current) return undefined;

      const nextSubjectId = patch.subjectId ?? current.subjectId;
      const subjectChanged = nextSubjectId !== current.subjectId;
      const candidateChapterId = patch.chapterId ?? current.chapterId;
      const chapter = candidateChapterId
        ? await targetDb.chapters.get(candidateChapterId)
        : undefined;
      const isLinked = Boolean(chapter && chapter.subjectId === nextSubjectId);

      const resolvedChapterId =
        isLinked && chapter
          ? chapter.id
          : subjectChanged || patch.chapterId !== undefined
            ? UNAVAILABLE_CHAPTER_ID
            : current.chapterId;
      const resolvedChapterTitle =
        isLinked && chapter
          ? chapter.title
          : subjectChanged
            ? getSubjectById(nextSubjectId).name
            : patch.chapterId !== undefined && patch.chapterId === ""
              ? getSubjectById(nextSubjectId).name
              : current.chapterTitle;
      const resolvedRefStatus = isLinked
        ? "linked"
        : subjectChanged || patch.chapterId !== undefined
          ? "unavailable"
          : current.chapterReferenceStatus;

      const updated: StudyTaskRecord = {
        ...current,
        title: patch.title !== undefined ? patch.title.trim() || current.title : current.title,
        subjectId: nextSubjectId,
        chapterId: resolvedChapterId,
        chapterTitle: resolvedChapterTitle,
        chapterReferenceStatus: resolvedRefStatus,
        plannedDate: isValidIsoCalendarDate(patch.plannedDate)
          ? patch.plannedDate.trim()
          : current.plannedDate,
        plannedMinutes:
          patch.plannedMinutes !== undefined
            ? sanitizePlannedMinutes(patch.plannedMinutes, current.plannedMinutes)
            : current.plannedMinutes,
        priority: patch.priority ?? current.priority,
        notes: patch.notes !== undefined ? patch.notes.trim() : current.notes,
        updatedAt: new Date().toISOString(),
      };

      await targetDb.studyTasks.put(updated);
      return updated;
    }
  );
}

export async function toggleStudyTaskComplete(
  taskId: string,
  targetDb: StudyArcDatabase = db
): Promise<{
  task?: StudyTaskRecord;
  xpAwarded: number;
  xpDelta: number;
  transaction?: XpTransactionRecord;
}> {
  let xpAwarded = 0;
  let xpDelta = 0;
  let updatedTask: StudyTaskRecord | undefined;
  let recordedTx: XpTransactionRecord | undefined;

  await targetDb.transaction(
    "rw",
    [targetDb.studyTasks, targetDb.xpTransactions, targetDb.progress],
    async () => {
      const task = await targetDb.studyTasks.get(taskId);
      if (!task) return;

      const subj = getSubjectById(task.subjectId);
      const now = new Date().toISOString();
      const prog =
        (await targetDb.progress.get("main")) ?? createEmptyProgressRecord();

      if (task.status !== "completed") {
        // Pending -> Completed: award configured XP once for this completion cycle
        const nextCycle = (task.xpToggleCount ?? 0) + 1;
        const legacyKey = `task:${task.id}`;
        const legacyExists = await targetDb.xpTransactions
          .where("sourceKey")
          .equals(legacyKey)
          .first();
        const grantSourceKey =
          nextCycle === 1 && !legacyExists
            ? legacyKey
            : `task:${task.id}:grant:${nextCycle}`;

        const alreadyGrantedForKey = await targetDb.xpTransactions
          .where("sourceKey")
          .equals(grantSourceKey)
          .first();

        // Guard against duplicate grant if task somehow already holds an active reward
        const hasActiveGrant = Boolean(
          task.xpGrantTransactionId ||
            (typeof task.xpAwardedAmount === "number" && task.xpAwardedAmount > 0)
        );

        let reward = 0;
        if (!alreadyGrantedForKey && !hasActiveGrant) {
          reward = Math.max(0, Math.round(calculateTaskCompletionXp(task.priority)));
          if (reward > 0) {
            const txId = nextUniqueTxId("tx");
            recordedTx = {
              id: txId,
              sourceKey: grantSourceKey,
              sourceType: "study_task",
              taskId: task.id,
              relatedTransactionId: null,
              amount: reward,
              label: `Task Done · ${subj.shortName}`,
              detail: `${task.title} (${task.priority})`,
              createdAt: now,
            };
            await targetDb.xpTransactions.put(recordedTx);

            await targetDb.progress.put({
              ...prog,
              xp: Math.max(0, prog.xp + reward),
              activities: [
                {
                  id: nextUniqueTxId("act"),
                  label: recordedTx.label,
                  detail: `${recordedTx.detail} · ${txId}`,
                  xp: reward,
                  timestamp: now,
                },
                ...prog.activities,
              ].slice(0, 40),
              updatedAt: now,
            });
          }
        }

        updatedTask = {
          ...task,
          status: "completed",
          completedAt: now,
          xpAwardedAmount: reward,
          xpGrantTransactionId: recordedTx?.id ?? task.xpGrantTransactionId ?? null,
          xpToggleCount: nextCycle,
          updatedAt: now,
        };
        await targetDb.studyTasks.put(updatedTask);
        xpAwarded = reward;
        xpDelta = reward;
      } else {
        // Completed -> Pending: reverse the exact reward originally granted to this task
        let originalGrantTx: XpTransactionRecord | undefined;
        if (task.xpGrantTransactionId) {
          originalGrantTx = await targetDb.xpTransactions.get(
            task.xpGrantTransactionId
          );
        }
        if (!originalGrantTx) {
          // Support reversing tasks completed prior to xpGrantTransactionId tracking
          const allTaskTx = await targetDb.xpTransactions
            .filter(
              (tx) =>
                tx.sourceType === "study_task" &&
                (tx.taskId === task.id ||
                  tx.sourceKey === `task:${task.id}` ||
                  tx.sourceKey.startsWith(`task:${task.id}:grant:`)) &&
                tx.amount > 0
            )
            .toArray();
          if (allTaskTx.length > 0) {
            allTaskTx.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
            originalGrantTx = allTaskTx[0];
          }
        }

        let actualDeducted = 0;
        if (originalGrantTx && originalGrantTx.amount > 0) {
          const reversalSourceKey = `task:${task.id}:reversal:${originalGrantTx.id}`;
          const existingReversal = await targetDb.xpTransactions
            .where("sourceKey")
            .equals(reversalSourceKey)
            .first();

          if (!existingReversal) {
            const targetReversal = Math.max(
              0,
              Math.round(
                typeof task.xpAwardedAmount === "number" &&
                  task.xpAwardedAmount > 0 &&
                  task.xpGrantTransactionId === originalGrantTx.id
                  ? task.xpAwardedAmount
                  : originalGrantTx.amount
              )
            );
            const nextXp = Math.max(0, prog.xp - targetReversal);
            actualDeducted = prog.xp - nextXp;

            const txId = nextUniqueTxId("tx");
            recordedTx = {
              id: txId,
              sourceKey: reversalSourceKey,
              sourceType: "study_task_reversal",
              taskId: task.id,
              relatedTransactionId: originalGrantTx.id,
              amount: -actualDeducted,
              label: `Task Reversed · ${subj.shortName}`,
              detail: `${task.title} · Reversed ${originalGrantTx.id}`,
              createdAt: now,
            };
            await targetDb.xpTransactions.put(recordedTx);

            await targetDb.progress.put({
              ...prog,
              xp: nextXp,
              activities: [
                {
                  id: nextUniqueTxId("act"),
                  label: recordedTx.label,
                  detail: `${recordedTx.detail} · ${txId}`,
                  xp: -actualDeducted,
                  timestamp: now,
                },
                ...prog.activities,
              ].slice(0, 40),
              updatedAt: now,
            });
          }
        }

        updatedTask = {
          ...task,
          status: "pending",
          completedAt: null,
          xpAwardedAmount: 0,
          xpGrantTransactionId: null,
          updatedAt: now,
        };
        await targetDb.studyTasks.put(updatedTask);
        xpAwarded = 0;
        xpDelta = -actualDeducted;
      }
    }
  );

  return {
    task: updatedTask,
    xpAwarded,
    xpDelta,
    transaction: recordedTx,
  };
}

export async function deleteStudyTask(
  taskId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.studyTasks.delete(taskId);
}

// ============================================================
// MODULE 5 — SPACED REVISION SCHEDULER CRUD
// ============================================================

export async function scheduleChapterRevision(
  params: {
    chapterId: string;
    startDateIso?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<RevisionItemRecord | undefined> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.revisionItems],
    async () => {
      const chapter = await targetDb.chapters.get(params.chapterId);
      if (!chapter) return undefined;

      const existingActive = await targetDb.revisionItems
        .where("chapterId")
        .equals(chapter.id)
        .filter((r) => r.status === "scheduled")
        .first();
      if (existingActive) return existingActive;

      const item = buildNewRevisionItem({
        chapter,
        startDateIso: params.startDateIso,
      });
      await targetDb.revisionItems.put(item);
      return item;
    }
  );
}

export async function completeRevisionItem(
  params: {
    revisionId: string;
    completedDateIso?: string;
    notes?: string;
    understood?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<{ item?: RevisionItemRecord; xpAwarded: number }> {
  let updated: RevisionItemRecord | undefined;
  let xpAwarded = 0;

  await targetDb.transaction(
    "rw",
    [targetDb.revisionItems, targetDb.xpTransactions, targetDb.progress],
    async () => {
      const current = await targetDb.revisionItems.get(params.revisionId);
      if (!current || current.status === "completed_cycle") return;

      const completedCycleNumber = current.cycleIndex + 1;
      const baseUpdated = advanceRevisionOnCompletion({
        item: current,
        completedDateIso: params.completedDateIso,
        notes: params.notes,
      });
      if (params.understood !== undefined && baseUpdated.history.length > 0) {
        baseUpdated.history[0] = {
          ...baseUpdated.history[0],
          understood: params.understood,
        };
      }
      updated = {
        ...baseUpdated,
        understood: params.understood ?? baseUpdated.understood ?? null,
      };
      await targetDb.revisionItems.put(updated);

      const subj = getSubjectById(current.subjectId);
      const res = await grantUniqueXpInTx(targetDb, {
        sourceKey: `revision:${current.id}:cycle:${completedCycleNumber}`,
        sourceType: "revision",
        amount: REWARD_RULES.revisionCompleteXp,
        label: `Revision Cycle ${completedCycleNumber} · ${subj.shortName}`,
        detail: current.chapterTitle,
      });
      xpAwarded = res.amount;
    }
  );

  return { item: updated, xpAwarded };
}

export async function rescheduleRevisionItem(
  revisionId: string,
  nextDueDate: string,
  targetDb: StudyArcDatabase = db
): Promise<RevisionItemRecord | undefined> {
  return targetDb.transaction("rw", [targetDb.revisionItems], async () => {
    const current = await targetDb.revisionItems.get(revisionId);
    if (!current) return undefined;
    const updated: RevisionItemRecord = {
      ...current,
      nextDueDate,
      status: "scheduled",
      updatedAt: new Date().toISOString(),
    };
    await targetDb.revisionItems.put(updated);
    return updated;
  });
}

export async function deleteRevisionItem(
  revisionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.revisionItems.delete(revisionId);
}

// ============================================================
// MODULE 6 — PRACTICE SCORE LOGGING (REAL DATA ONLY)
// ============================================================

export async function logChapterPractice(
  input: {
    chapterId: string;
    correctCount: number;
    totalCount: number;
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<PracticeLogRecord | undefined> {
  const total = Math.max(1, Math.round(input.totalCount));
  const correct = Math.max(0, Math.min(total, Math.round(input.correctCount)));
  const accuracyPercent = Math.round((correct / total) * 100);

  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.practiceLogs],
    async () => {
      const chapter = await targetDb.chapters.get(input.chapterId);
      if (!chapter) return undefined;
      const record: PracticeLogRecord = {
        id: `prac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subjectId: chapter.subjectId,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        correctCount: correct,
        totalCount: total,
        accuracyPercent,
        notes: input.notes?.trim() ?? "",
        recordedAt: new Date().toISOString(),
      };
      await targetDb.practiceLogs.put(record);
      return record;
    }
  );
}

// ============================================================
// PHASE 4 — ADAPTIVE LEARNING OS REPOSITORY OPERATIONS
// ============================================================

export async function updateStudentProfile(
  patch: Partial<Omit<StudentProfileRecord, "id" | "createdAt">>,
  targetDb: StudyArcDatabase = db
): Promise<StudentProfileRecord> {
  return targetDb.transaction("rw", [targetDb.studentProfile], async () => {
    const current =
      (await targetDb.studentProfile.get("main")) ?? createDefaultStudentProfile();
    const updated: StudentProfileRecord = {
      ...current,
      ...patch,
      id: "main",
      name:
        patch.name !== undefined ? patch.name.trim() || current.name : current.name,
      dailyAvailableMinutes:
        typeof patch.dailyAvailableMinutes === "number" &&
        Number.isFinite(patch.dailyAvailableMinutes)
          ? Math.max(20, Math.min(480, Math.round(patch.dailyAvailableMinutes)))
          : current.dailyAvailableMinutes,
      updatedAt: new Date().toISOString(),
    };
    await targetDb.studentProfile.put(updated);
    return updated;
  });
}

export async function updateProgressionPolicy(
  levels: AcademicProgressionPolicyRecord["levels"],
  targetDb: StudyArcDatabase = db
): Promise<AcademicProgressionPolicyRecord> {
  return targetDb.transaction("rw", [targetDb.progressionPolicy], async () => {
    const current =
      (await targetDb.progressionPolicy.get("default")) ??
      createDefaultProgressionPolicy();
    const updated: AcademicProgressionPolicyRecord = {
      id: "default",
      version: current.version + 1,
      updatedAt: new Date().toISOString(),
      levels: [...levels].sort((a, b) => a.level - b.level),
    };
    await targetDb.progressionPolicy.put(updated);
    return updated;
  });
}

export async function recordProgressionTransitionIfChanged(
  params: {
    currentLevel: AcademicLevelNumber;
    currentTitle: AcademicLevelTitle;
    syllabusCompletionPercent: number;
    demonstratedMasteryPercent: number | null;
    trigger: AcademicProgressionHistoryRecord["trigger"];
  },
  targetDb: StudyArcDatabase = db
): Promise<AcademicProgressionHistoryRecord | null> {
  return targetDb.transaction("rw", [targetDb.academicProgressionHistory], async () => {
    const existing = await targetDb.academicProgressionHistory
      .orderBy("achievedAt")
      .reverse()
      .toArray();
    const lastLevel: AcademicLevelNumber = existing[0]?.toLevel ?? 1;
    if (params.currentLevel <= lastLevel && existing.length > 0) {
      return null;
    }
    if (params.currentLevel === 1 && existing.length === 0) {
      return null;
    }
    const record: AcademicProgressionHistoryRecord = {
      id: nextUniqueTxId("prog"),
      fromLevel: lastLevel,
      toLevel: params.currentLevel,
      toTitle: params.currentTitle,
      syllabusCompletionPercent: params.syllabusCompletionPercent,
      demonstratedMasteryPercent: params.demonstratedMasteryPercent,
      trigger: params.trigger,
      achievedAt: new Date().toISOString(),
    };
    await targetDb.academicProgressionHistory.put(record);
    return record;
  });
}

export async function createExamEvent(
  input: {
    title: string;
    subjectId: SubjectId | "all";
    examDate: string;
    targetChapterIds?: string[];
    notes?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<ExamEventRecord> {
  const title = input.title.trim();
  if (!title) throw new Error("Exam title is required.");
  if (!isValidIsoCalendarDate(input.examDate)) {
    throw new Error("Please select a valid calendar date for the exam.");
  }
  const now = new Date().toISOString();
  const exam: ExamEventRecord = {
    id: nextUniqueTxId("exam"),
    title,
    subjectId: input.subjectId,
    examDate: input.examDate.trim(),
    targetChapterIds: input.targetChapterIds ?? [],
    notes: input.notes?.trim() ?? "",
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.exams.put(exam);
  return exam;
}

export async function deleteExamEvent(
  examId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.exams.delete(examId);
}

export async function addChapterDependency(
  input: {
    chapterId: string;
    prerequisiteChapterId: string;
    requiredConcept: string;
    strength: DependencyStrength;
    minDiagnosticPercent?: number;
    reason: string;
    verified: boolean;
    sourceLabel?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterDependencyRecord> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.chapterDependencies],
    async () => {
      const [chapter, prereq, existing] = await Promise.all([
        targetDb.chapters.get(input.chapterId),
        targetDb.chapters.get(input.prerequisiteChapterId),
        targetDb.chapterDependencies.toArray(),
      ]);
      if (!chapter || !prereq) {
        throw new Error("Both target chapter and prerequisite chapter must exist.");
      }
      if (wouldCreateDependencyCycle(existing, input.chapterId, input.prerequisiteChapterId)) {
        throw new Error(
          "Cannot add dependency because it would create a circular prerequisite loop."
        );
      }
      const duplicate = existing.find(
        (d) =>
          d.chapterId === input.chapterId &&
          d.prerequisiteChapterId === input.prerequisiteChapterId
      );
      const now = new Date().toISOString();
      const record: ChapterDependencyRecord = {
        id: duplicate?.id ?? nextUniqueTxId("dep"),
        chapterId: input.chapterId,
        prerequisiteChapterId: input.prerequisiteChapterId,
        requiredConcept: input.requiredConcept.trim() || prereq.title,
        strength: input.strength,
        minDiagnosticPercent: Math.max(
          40,
          Math.min(90, Math.round(input.minDiagnosticPercent ?? 60))
        ),
        reason:
          input.reason.trim() ||
          `Foundational concepts from ${prereq.title} support ${chapter.title}.`,
        verified: Boolean(input.verified),
        sourceLabel:
          input.sourceLabel?.trim() ||
          (input.verified ? "User-verified curriculum rule" : "Draft unverified rule"),
        createdAt: duplicate?.createdAt ?? now,
        updatedAt: now,
      };
      await targetDb.chapterDependencies.put(record);
      return record;
    }
  );
}

export async function deleteChapterDependency(
  dependencyId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.chapterDependencies.delete(dependencyId);
}

export async function syncSuggestedDependencies(
  targetDb: StudyArcDatabase = db
): Promise<ChapterDependencyRecord[]> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.chapterDependencies],
    async () => {
      const [chapters, existing] = await Promise.all([
        targetDb.chapters.toArray(),
        targetDb.chapterDependencies.toArray(),
      ]);
      const created = suggestVerifiedDependenciesForChapters(chapters, existing);
      if (created.length > 0) {
        await targetDb.chapterDependencies.bulkPut(created);
      }
      return created;
    }
  );
}

export async function recordPrerequisiteUnlock(
  input: {
    chapterId: string;
    prerequisiteChapterId: string;
    method: PrerequisiteUnlockRecord["method"];
    scorePercent?: number;
    weakConcepts?: string[];
    warningAcknowledged?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<{ unlock: PrerequisiteUnlockRecord; xpAwarded: number }> {
  let unlock!: PrerequisiteUnlockRecord;
  let xpAwarded = 0;

  await targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.prerequisiteUnlocks,
      targetDb.xpTransactions,
      targetDb.progress,
    ],
    async () => {
      const now = new Date().toISOString();
      unlock = {
        id: nextUniqueTxId("unlock"),
        chapterId: input.chapterId,
        prerequisiteChapterId: input.prerequisiteChapterId,
        method: input.method,
        scorePercent: input.scorePercent,
        weakConcepts: input.weakConcepts,
        warningAcknowledged: input.warningAcknowledged,
        unlockedAt: now,
      };
      await targetDb.prerequisiteUnlocks.put(unlock);

      if (input.method === "diagnostic") {
        const targetCh = await targetDb.chapters.get(input.chapterId);
        const res = await grantUniqueXpInTx(targetDb, {
          sourceKey: `diag:${input.chapterId}:${input.prerequisiteChapterId}`,
          sourceType: "diagnostic_pass",
          amount: REWARD_RULES.diagnosticPassXp,
          label: "Prerequisite Diagnostic Passed",
          detail: targetCh ? `Unlocked ${targetCh.title}` : input.chapterId,
          timestamp: now,
        });
        xpAwarded = res.amount;
      }
    }
  );

  return { unlock, xpAwarded };
}

export async function saveQuestionsToBank(
  questions: QuestionRecord[],
  targetDb: StudyArcDatabase = db
): Promise<void> {
  if (questions.length === 0) return;
  await targetDb.questions.bulkPut(questions);
}

export async function createManualQuestion(
  input: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    topic: string;
    category: QuestionCategory;
    difficulty: QuestionDifficulty;
    marks: number;
    prompt: string;
    options?: string[];
    correctOptionIndex?: number;
    correctAnswerText: string;
    markingScheme: string[];
    explanation: string;
    conceptTags?: string[];
    sourceType?: QuestionRecord["sourceType"];
    sourceNote?: string;
    pyqYearLabel?: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<QuestionRecord> {
  const now = new Date().toISOString();
  const isVerifiedPyq = input.sourceType === "verified_pyq";
  const record: QuestionRecord = {
    id: nextUniqueTxId("q-manual"),
    subjectId: input.subjectId,
    chapterId: input.chapterId,
    chapterTitle: input.chapterTitle,
    topic: input.topic.trim() || input.chapterTitle,
    category: input.category,
    difficulty: input.difficulty,
    marks: Math.max(1, Math.min(10, Math.round(input.marks || 1))),
    prompt: input.prompt.trim(),
    options:
      Array.isArray(input.options) && input.options.filter((o) => o.trim()).length >= 2
        ? input.options.map((o) => o.trim())
        : undefined,
    correctOptionIndex:
      typeof input.correctOptionIndex === "number" ? input.correctOptionIndex : undefined,
    correctAnswerText: input.correctAnswerText.trim(),
    markingScheme:
      input.markingScheme.filter((s) => s.trim()).length > 0
        ? input.markingScheme.filter((s) => s.trim())
        : [input.explanation.trim() || input.correctAnswerText.trim()],
    explanation: input.explanation.trim() || input.correctAnswerText.trim(),
    conceptTags:
      input.conceptTags && input.conceptTags.length > 0
        ? input.conceptTags
        : [input.topic.trim() || input.chapterTitle],
    sourceType: isVerifiedPyq ? "verified_pyq" : "manual_local",
    sourceNote: isVerifiedPyq
      ? input.sourceNote?.trim() || "User-entered CBSE PYQ"
      : input.sourceNote?.trim() || "Manual Question Bank Entry",
    pyqYearLabel: isVerifiedPyq ? input.pyqYearLabel?.trim() : undefined,
    bookmarked: false,
    createdAt: now,
    updatedAt: now,
  };
  await targetDb.questions.put(record);
  return record;
}

export async function toggleQuestionBookmark(
  questionId: string,
  targetDb: StudyArcDatabase = db
): Promise<boolean> {
  return targetDb.transaction("rw", [targetDb.questions], async () => {
    const q = await targetDb.questions.get(questionId);
    if (!q) return false;
    const next = !q.bookmarked;
    await targetDb.questions.put({
      ...q,
      bookmarked: next,
      updatedAt: new Date().toISOString(),
    });
    return next;
  });
}

export async function saveAssessmentOutcome(
  params: {
    assessment: AssessmentRecord;
    attempts: QuestionAttemptRecord[];
    result: AssessmentResultRecord;
    mistakes: MistakeRecord[];
  },
  targetDb: StudyArcDatabase = db
): Promise<{
  xpAwarded: number;
  unlockRecorded?: PrerequisiteUnlockRecord;
}> {
  let xpAwarded = 0;
  let unlockRecorded: PrerequisiteUnlockRecord | undefined;

  await targetDb.transaction(
    "rw",
    [
      targetDb.assessments,
      targetDb.assessmentResults,
      targetDb.questionAttempts,
      targetDb.mistakes,
      targetDb.prerequisiteUnlocks,
      targetDb.xpTransactions,
      targetDb.progress,
      targetDb.chapters,
    ],
    async () => {
      const completedAt = params.result.completedAt || new Date().toISOString();
      await targetDb.assessments.put({
        ...params.assessment,
        status: "completed",
        completedAt,
      });
      await targetDb.assessmentResults.put(params.result);
      if (params.attempts.length > 0) {
        await targetDb.questionAttempts.bulkPut(params.attempts);
      }
      if (params.mistakes.length > 0) {
        await targetDb.mistakes.bulkPut(params.mistakes);
      }

      const practiceXp = Math.min(
        80,
        params.result.correctCount * REWARD_RULES.questionPracticeCorrectXp
      );
      if (practiceXp > 0) {
        const res = await grantUniqueXpInTx(targetDb, {
          sourceKey: `assess_xp:${params.assessment.id}`,
          sourceType: "question_practice",
          amount: practiceXp,
          label: `Question Forge · ${params.assessment.title}`,
          detail: `${params.result.correctCount}/${params.result.totalQuestions} correct (${params.result.scorePercent}%)`,
          timestamp: completedAt,
        });
        xpAwarded += res.amount;
      }

      if (
        params.assessment.mode === "diagnostic" &&
        params.result.passed &&
        params.assessment.targetChapterId &&
        params.assessment.prerequisiteChapterId
      ) {
        unlockRecorded = {
          id: nextUniqueTxId("unlock"),
          chapterId: params.assessment.targetChapterId,
          prerequisiteChapterId: params.assessment.prerequisiteChapterId,
          method: "diagnostic",
          scorePercent: params.result.scorePercent,
          weakConcepts: params.result.weakTopics,
          unlockedAt: completedAt,
        };
        await targetDb.prerequisiteUnlocks.put(unlockRecorded);
        const targetCh = await targetDb.chapters.get(params.assessment.targetChapterId);
        const diagRes = await grantUniqueXpInTx(targetDb, {
          sourceKey: `diag:${params.assessment.targetChapterId}:${params.assessment.prerequisiteChapterId}`,
          sourceType: "diagnostic_pass",
          amount: REWARD_RULES.diagnosticPassXp,
          label: "Prerequisite Diagnostic Passed",
          detail: targetCh
            ? `Unlocked ${targetCh.title} (${params.result.scorePercent}%)`
            : `${params.result.scorePercent}%`,
          timestamp: completedAt,
        });
        xpAwarded += diagRes.amount;
      }

      if (
        params.assessment.mode === "level_assessment" &&
        params.result.passed &&
        params.assessment.targetLevel
      ) {
        const lvlRes = await grantUniqueXpInTx(targetDb, {
          sourceKey: `level_assess:${params.assessment.targetLevel}`,
          sourceType: "level_assessment_pass",
          amount: REWARD_RULES.levelAssessmentPassXp,
          label: `Academic Level ${params.assessment.targetLevel} Assessment Passed`,
          detail: `${params.result.scorePercent}% score`,
          timestamp: completedAt,
        });
        xpAwarded += lvlRes.amount;
      }
    }
  );

  return { xpAwarded, unlockRecorded };
}

export async function markMistakeCorrected(
  mistakeId: string,
  corrected: boolean,
  targetDb: StudyArcDatabase = db
): Promise<MistakeRecord | undefined> {
  return targetDb.transaction("rw", [targetDb.mistakes], async () => {
    const m = await targetDb.mistakes.get(mistakeId);
    if (!m) return undefined;
    const updated: MistakeRecord = {
      ...m,
      corrected,
      correctedAt: corrected ? new Date().toISOString() : null,
    };
    await targetDb.mistakes.put(updated);
    return updated;
  });
}

export async function saveScheduleRecommendation(
  rec: ScheduleRecommendationRecord,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  const now = new Date().toISOString();
  await targetDb.transaction(
    "rw",
    [targetDb.scheduleRecommendations],
    async () => {
      // Supersede any prior pending proposals so repeated reschedules never stack stale duplicates.
      const priorPending = await targetDb.scheduleRecommendations
        .where("status")
        .equals("pending_approval")
        .toArray();
      const superseded = priorPending
        .filter((p) => p.id !== rec.id)
        .map((p) => ({
          ...p,
          status: "dismissed" as const,
          updatedAt: now,
        }));
      if (superseded.length > 0) {
        await targetDb.scheduleRecommendations.bulkPut(superseded);
      }
      await targetDb.scheduleRecommendations.put(rec);
    }
  );
}

export async function approveScheduleRecommendationBlocks(
  params: {
    recommendationId: string;
    acceptedBlocks: ProposedScheduleBlock[];
    source: "ai_planner" | "rule_planner";
    replacePendingTaskIds?: string[];
  },
  targetDb: StudyArcDatabase = db
): Promise<StudyTaskRecord[]> {
  const created: StudyTaskRecord[] = [];
  const now = new Date().toISOString();
  const todayIso = getTodayIso();

  await targetDb.transaction(
    "rw",
    [targetDb.studyTasks, targetDb.chapters, targetDb.scheduleRecommendations],
    async () => {
      const rec = await targetDb.scheduleRecommendations.get(params.recommendationId);
      if (rec && rec.status !== "pending_approval") {
        // Idempotent guard: already applied or dismissed proposal cannot be re-applied.
        return;
      }

      // ONLY delete/replace explicitly approved PENDING tasks for today or future dates.
      // Completed tasks, their XP, and historical (< todayIso) tasks are NEVER deleted.
      const replaceIds = new Set(params.replacePendingTaskIds ?? []);
      if (replaceIds.size > 0) {
        const candidates = await targetDb.studyTasks.bulkGet(Array.from(replaceIds));
        const safePendingIdsToReplace = candidates
          .filter(
            (t): t is StudyTaskRecord =>
              Boolean(t) &&
              t!.status === "pending" &&
              t!.plannedDate >= todayIso
          )
          .map((t) => t.id);
        if (safePendingIdsToReplace.length > 0) {
          await targetDb.studyTasks.bulkDelete(safePendingIdsToReplace);
        }
      }

      const existingTasks = await targetDb.studyTasks.toArray();
      const existingKeys = new Set(
        existingTasks
          .filter((t) => t.status === "pending")
          .map(
            (t) => `${t.plannedDate}::${t.chapterId}::${t.title.trim().toLowerCase()}`
          )
      );

      for (const blk of params.acceptedBlocks) {
        const key = `${blk.plannedDate}::${blk.chapterId}::${blk.title.trim().toLowerCase()}`;
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const ch = await targetDb.chapters.get(blk.chapterId);
        const linked = Boolean(ch && ch.subjectId === blk.subjectId);
        const task: StudyTaskRecord = {
          id: nextUniqueTxId("task"),
          title: blk.title.trim() || blk.chapterTitle,
          subjectId: blk.subjectId,
          chapterId: linked && ch ? ch.id : UNAVAILABLE_CHAPTER_ID,
          chapterTitle: linked && ch ? ch.title : blk.chapterTitle,
          chapterReferenceStatus: linked ? "linked" : "unavailable",
          topic: blk.topic,
          taskType: blk.taskType,
          plannedDate: isValidIsoCalendarDate(blk.plannedDate)
            ? blk.plannedDate
            : getTodayIso(),
          plannedMinutes: sanitizePlannedMinutes(blk.plannedMinutes, 30),
          priority: blk.priority,
          recommendedQuestionCount: blk.recommendedQuestionCount,
          difficulty: blk.difficulty,
          reason: blk.reason,
          completionCriteria: blk.completionCriteria,
          source: params.source,
          status: "pending",
          notes: `${blk.reason} Target: ${blk.completionCriteria}`,
          completedAt: null,
          scheduledStartTime: blk.startTime,
          scheduledEndTime: blk.endTime,
          createdAt: now,
          updatedAt: now,
        };
        created.push(task);
      }

      if (created.length > 0) {
        await targetDb.studyTasks.bulkPut(created);
      }

      if (rec) {
        await targetDb.scheduleRecommendations.put({
          ...rec,
          status: "applied",
          updatedAt: now,
        });
      }
    }
  );

  return created;
}

// ============================================================
// P5 AMENDMENT — AVAILABILITY & COMMITMENT REPOSITORY OPS
// ============================================================

export async function saveDailyAvailability(
  record: DailyAvailabilityRecord,
  targetDb: StudyArcDatabase = db
): Promise<DailyAvailabilityRecord> {
  const saved: DailyAvailabilityRecord = {
    ...record,
    updatedAt: new Date().toISOString(),
  };
  await targetDb.dailyAvailability.put(saved);
  return saved;
}

export async function deleteDailyAvailabilityOverride(
  dateIso: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.dailyAvailability.delete(dateIso);
}

export async function saveWeeklyAvailabilityProfile(
  profile: WeeklyAvailabilityProfileRecord,
  targetDb: StudyArcDatabase = db
): Promise<WeeklyAvailabilityProfileRecord> {
  const saved: WeeklyAvailabilityProfileRecord = {
    ...profile,
    id: "main",
    updatedAt: new Date().toISOString(),
  };
  await targetDb.weeklyAvailability.put(saved);
  return saved;
}

export async function dismissScheduleRecommendation(
  recommendationId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.scheduleRecommendations.update(recommendationId, {
    status: "dismissed",
    updatedAt: new Date().toISOString(),
  });
}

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
] as const;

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
    if (targetDb === db && initPromise) {
      await initPromise.catch(() => undefined);
    }

    await targetDb.open();

    const defaultPreferences = getDefaultPreferences();
    const restoredAt = new Date().toISOString();
    const shouldClearLocalStorage = options?.clearLocalStorage ?? targetDb === db;
    let preservedOfficialChaptersCount = 0;
    let restoredChaptersCount = 0;

    await targetDb.transaction(
      "rw",
      [
        targetDb.subjects,
        targetDb.chapters,
        targetDb.missions,
        targetDb.studySessions,
        targetDb.progress,
        targetDb.studyTasks,
        targetDb.revisionItems,
        targetDb.xpTransactions,
        targetDb.practiceLogs,
        targetDb.studentProfile,
        targetDb.progressionPolicy,
        targetDb.academicProgressionHistory,
        targetDb.exams,
        targetDb.chapterDependencies,
        targetDb.prerequisiteUnlocks,
        targetDb.questions,
        targetDb.questionAttempts,
        targetDb.assessments,
        targetDb.assessmentResults,
        targetDb.mistakes,
        targetDb.scheduleRecommendations,
        targetDb.curriculumMeta,
        targetDb.curriculumSources,
        targetDb.curriculumPendingUpdates,
        targetDb.curriculumUpdateHistory,
        targetDb.chapterIdMappings,
        targetDb.dailyAvailability,
        targetDb.weeklyAvailability,
      ],
      async () => {
        // Read official verified CBSE curriculum BEFORE clearing so we preserve it cleanly.
        const [existingChapters, existingMeta, existingSources] = await Promise.all([
          targetDb.chapters.toArray(),
          targetDb.curriculumMeta.get("main"),
          targetDb.curriculumSources.toArray(),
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

        const emptyProgress: ProgressRecord = {
          ...createEmptyProgressRecord(),
          xp: 0,
          streakDays: 0,
          longestStreakDays: 0,
          lastStudyDate: null,
          schemaVersion: 7,
          activities: [],
          updatedAt: restoredAt,
        };

        await Promise.all([
          targetDb.subjects.clear(),
          targetDb.chapters.clear(),
          targetDb.missions.clear(),
          targetDb.studySessions.clear(),
          targetDb.progress.clear(),
          targetDb.studyTasks.clear(),
          targetDb.revisionItems.clear(),
          targetDb.xpTransactions.clear(),
          targetDb.practiceLogs.clear(),
          targetDb.studentProfile.clear(),
          targetDb.progressionPolicy.clear(),
          targetDb.academicProgressionHistory.clear(),
          targetDb.exams.clear(),
          targetDb.chapterDependencies.clear(),
          targetDb.prerequisiteUnlocks.clear(),
          targetDb.questions.clear(),
          targetDb.questionAttempts.clear(),
          targetDb.assessments.clear(),
          targetDb.assessmentResults.clear(),
          targetDb.mistakes.clear(),
          targetDb.scheduleRecommendations.clear(),
          targetDb.curriculumMeta.clear(),
          targetDb.curriculumSources.clear(),
          targetDb.curriculumPendingUpdates.clear(),
          targetDb.curriculumUpdateHistory.clear(),
          targetDb.chapterIdMappings.clear(),
          targetDb.dailyAvailability.clear(),
          targetDb.weeklyAvailability.clear(),
        ]);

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

        // Atomic post-reset verification inside the same transaction.
        // Throwing here rolls back all 28 tables so partial resets can never commit.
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
    if (targetDb === db) {
      initPromise = null;
    }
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
  ]);

  const reconciledSessions = reconcileStudySessions(chapters, studySessions);

  return {
    schema: "study-arc-backup",
    version: 7,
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
  if (typeof obj.version !== "number" || obj.version < 1 || obj.version > 7) {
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
  ] as const;
  for (const field of optionalArrayFields) {
    if (data[field] !== undefined && !Array.isArray(data[field])) {
      return { valid: false, error: `Backup ${field} must be an array.` };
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
    schemaVersion: 7,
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
      ? backup.data.questions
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
    [
      targetDb.subjects,
      targetDb.chapters,
      targetDb.missions,
      targetDb.studySessions,
      targetDb.progress,
      targetDb.studyTasks,
      targetDb.revisionItems,
      targetDb.xpTransactions,
      targetDb.practiceLogs,
      targetDb.studentProfile,
      targetDb.progressionPolicy,
      targetDb.academicProgressionHistory,
      targetDb.exams,
      targetDb.chapterDependencies,
      targetDb.prerequisiteUnlocks,
      targetDb.questions,
      targetDb.questionAttempts,
      targetDb.assessments,
      targetDb.assessmentResults,
      targetDb.mistakes,
      targetDb.scheduleRecommendations,
      targetDb.curriculumMeta,
      targetDb.curriculumSources,
      targetDb.curriculumPendingUpdates,
      targetDb.curriculumUpdateHistory,
      targetDb.chapterIdMappings,
      targetDb.dailyAvailability,
      targetDb.weeklyAvailability,
    ],
    async () => {
      await Promise.all([
        targetDb.subjects.clear(),
        targetDb.chapters.clear(),
        targetDb.missions.clear(),
        targetDb.studySessions.clear(),
        targetDb.progress.clear(),
        targetDb.studyTasks.clear(),
        targetDb.revisionItems.clear(),
        targetDb.xpTransactions.clear(),
        targetDb.practiceLogs.clear(),
        targetDb.studentProfile.clear(),
        targetDb.progressionPolicy.clear(),
        targetDb.academicProgressionHistory.clear(),
        targetDb.exams.clear(),
        targetDb.chapterDependencies.clear(),
        targetDb.prerequisiteUnlocks.clear(),
        targetDb.questions.clear(),
        targetDb.questionAttempts.clear(),
        targetDb.assessments.clear(),
        targetDb.assessmentResults.clear(),
        targetDb.mistakes.clear(),
        targetDb.scheduleRecommendations.clear(),
        targetDb.curriculumMeta.clear(),
        targetDb.curriculumSources.clear(),
        targetDb.curriculumPendingUpdates.clear(),
        targetDb.curriculumUpdateHistory.clear(),
        targetDb.chapterIdMappings.clear(),
        targetDb.dailyAvailability.clear(),
        targetDb.weeklyAvailability.clear(),
      ]);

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

// ============================================================
// PHASE 4.1 — SELF-UPDATING CBSE CURRICULUM REPOSITORY OPS
// ============================================================

export interface CurriculumSyncOutcome {
  skippedDuplicate: boolean;
  appliedCount: number;
  awaitingApprovalCount: number;
  rejectedCount: number;
  manifestVersion: string;
  academicYear: string;
}

export async function syncCurriculumFromManifest(
  params: {
    manifest: CurriculumManifest;
    manifestUrl: string;
    etag?: string | null;
    force?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<CurriculumSyncOutcome> {
  const { manifest, manifestUrl, etag, force } = params;
  const now = new Date().toISOString();
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  return targetDb.transaction(
    "rw",
    [
      targetDb.subjects,
      targetDb.chapters,
      targetDb.missions,
      targetDb.studyTasks,
      targetDb.studentProfile,
      targetDb.chapterDependencies,
      targetDb.curriculumMeta,
      targetDb.curriculumSources,
      targetDb.curriculumPendingUpdates,
      targetDb.curriculumUpdateHistory,
      targetDb.chapterIdMappings,
    ],
    async () => {
      const [
        meta,
        existingChapters,
        existingTasks,
        existingHistory,
        existingPending,
        existingMappings,
        existingDeps,
        existingSubjects,
        studentProfile,
      ] = await Promise.all([
        targetDb.curriculumMeta.get("main"),
        targetDb.chapters.toArray(),
        targetDb.studyTasks.toArray(),
        targetDb.curriculumUpdateHistory.toArray(),
        targetDb.curriculumPendingUpdates.toArray(),
        targetDb.chapterIdMappings.toArray(),
        targetDb.chapterDependencies.toArray(),
        targetDb.subjects.toArray(),
        targetDb.studentProfile.get("main"),
      ]);

      const currentMeta = meta ?? createInitialCurriculumMeta();
      const sameVersionAndChecksum =
        !force &&
        currentMeta.localCurriculumVersion === manifest.manifestVersion &&
        currentMeta.lastManifestChecksum === manifest.checksum &&
        existingChapters.some((c) => c.originType === "official_cbse");

      if (manifest.sources.length > 0) {
        await targetDb.curriculumSources.bulkPut(manifest.sources);
      }

      if (sameVersionAndChecksum) {
        await targetDb.curriculumMeta.put({
          ...currentMeta,
          latestAvailableVersion: manifest.manifestVersion,
          connectionStatus: "connected",
          lastCheckedAt: now,
          nextScheduledCheckAt: nextWeek,
          lastError: null,
          lastManifestUrl: manifestUrl,
          lastManifestEtag: etag ?? currentMeta.lastManifestEtag,
        });
        return {
          skippedDuplicate: true,
          appliedCount: 0,
          awaitingApprovalCount: existingPending.length,
          rejectedCount: 0,
          manifestVersion: manifest.manifestVersion,
          academicYear: manifest.academicYear,
        };
      }

      const plan = computeCurriculumSyncPlan({
        manifest,
        existingChapters,
        existingTasks,
        existingHistory,
        existingPending,
        existingMappings,
        localAcademicYear: currentMeta.academicYear,
      });

      if (plan.placeholderIdsToRemove.length > 0) {
        await targetDb.chapters.bulkDelete(plan.placeholderIdsToRemove);
        await targetDb.missions
          .where("chapterId")
          .anyOf(plan.placeholderIdsToRemove)
          .delete();
      }
      if (plan.updatedChapters.length > 0) {
        await targetDb.chapters.bulkPut(plan.updatedChapters);
      }
      if (plan.newMissions.length > 0) {
        await targetDb.missions.bulkPut(plan.newMissions);
      }
      if (plan.pendingApprovalsToStore.length > 0) {
        await targetDb.curriculumPendingUpdates.bulkPut(plan.pendingApprovalsToStore);
      }
      if (plan.historyRecordsToAppend.length > 0) {
        await targetDb.curriculumUpdateHistory.bulkPut(plan.historyRecordsToAppend);
      }
      if (plan.flaggedTasksToUpdate.length > 0) {
        await targetDb.studyTasks.bulkPut(plan.flaggedTasksToUpdate);
      }

      // Update academic year metadata on subjects & studentProfile cleanly if verified year updated
      if (existingSubjects.some((s) => s.academicYear !== manifest.academicYear)) {
        await targetDb.subjects.bulkPut(
          existingSubjects.map((s) => ({
            ...s,
            academicYear: manifest.academicYear,
          }))
        );
      }
      if (studentProfile && studentProfile.academicYear !== manifest.academicYear) {
        await targetDb.studentProfile.put({
          ...studentProfile,
          academicYear: manifest.academicYear,
          updatedAt: now,
        });
      }

      // Recompute verified prerequisite suggestions over active official/user chapters
      const latestChapters = await targetDb.chapters.toArray();
      const newDeps = suggestVerifiedDependenciesForChapters(latestChapters, existingDeps);
      if (newDeps.length > 0) {
        await targetDb.chapterDependencies.bulkPut(newDeps);
      }

      await targetDb.curriculumMeta.put({
        ...currentMeta,
        localCurriculumVersion: manifest.manifestVersion,
        latestAvailableVersion: manifest.manifestVersion,
        academicYear: manifest.academicYear,
        connectionStatus: "connected",
        lastCheckedAt: now,
        lastSuccessfulSyncAt: now,
        nextScheduledCheckAt: nextWeek,
        lastError: null,
        lastManifestUrl: manifestUrl,
        lastManifestChecksum: manifest.checksum,
        lastManifestEtag: etag ?? currentMeta.lastManifestEtag,
      });

      return {
        skippedDuplicate: false,
        appliedCount: plan.appliedCount,
        awaitingApprovalCount: plan.awaitingApprovalCount,
        rejectedCount: plan.rejectedCount,
        manifestVersion: manifest.manifestVersion,
        academicYear: manifest.academicYear,
      };
    }
  );
}

export async function approveCurriculumUpdate(
  changeId: string,
  targetDb: StudyArcDatabase = db
): Promise<{ applied: boolean; detail: string }> {
  const now = new Date().toISOString();

  return targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.missions,
      targetDb.studySessions,
      targetDb.studyTasks,
      targetDb.revisionItems,
      targetDb.chapterDependencies,
      targetDb.curriculumPendingUpdates,
      targetDb.curriculumUpdateHistory,
      targetDb.chapterIdMappings,
      targetDb.curriculumMeta,
    ],
    async () => {
      const change = await targetDb.curriculumPendingUpdates.get(changeId);
      if (!change) {
        return { applied: false, detail: "Pending curriculum update not found." };
      }

      const meta = (await targetDb.curriculumMeta.get("main")) ?? createInitialCurriculumMeta();
      const allChapters = await targetDb.chapters.toArray();
      let detail = `Approved ${change.affectedChapterTitle}.`;

      if (change.changeType === "renamed_chapter" && change.proposedChapter) {
        const target = allChapters.find(
          (c) =>
            c.subjectId === change.subjectId &&
            !c.archived &&
            (c.canonicalKey === change.affectedChapterKey ||
              c.id === change.affectedChapterKey ||
              c.title.trim().toLowerCase() === change.oldValue.trim().toLowerCase())
        );

        if (target) {
          const updated = buildChapterRecordFromExtracted({
            spec: change.proposedChapter,
            academicYear: meta.academicYear,
            order: target.order,
            existing: {
              ...target,
              previousTitle: target.title,
            },
          });
          await targetDb.chapters.put(updated);

          // Update display chapterTitle across linked historical logs without altering chapter ID or XP
          const [sessions, tasks, revisions] = await Promise.all([
            targetDb.studySessions.where("chapterId").equals(target.id).toArray(),
            targetDb.studyTasks.where("chapterId").equals(target.id).toArray(),
            targetDb.revisionItems.where("chapterId").equals(target.id).toArray(),
          ]);
          if (sessions.length > 0) {
            await targetDb.studySessions.bulkPut(
              sessions.map((s) => ({ ...s, chapterTitle: updated.title }))
            );
          }
          if (tasks.length > 0) {
            await targetDb.studyTasks.bulkPut(
              tasks.map((t) => ({
                ...t,
                chapterTitle: updated.title,
                updatedAt: now,
              }))
            );
          }
          if (revisions.length > 0) {
            await targetDb.revisionItems.bulkPut(
              revisions.map((r) => ({
                ...r,
                chapterTitle: updated.title,
                updatedAt: now,
              }))
            );
          }

          await targetDb.chapterIdMappings.put({
            id: nextUniqueTxId("map"),
            subjectId: target.subjectId,
            oldChapterId: target.id,
            oldTitle: target.title,
            newChapterId: updated.id,
            newTitle: updated.title,
            canonicalKey: change.proposedChapter.canonicalKey,
            mappedAt: now,
          });
          detail = `Remapped "${target.title}" → "${updated.title}" with 100% progress & XP preserved.`;
        }
      } else if (change.changeType === "removed_chapter") {
        const target = allChapters.find(
          (c) =>
            c.subjectId === change.subjectId &&
            !c.archived &&
            (c.canonicalKey === change.affectedChapterKey ||
              c.id === change.affectedChapterKey ||
              c.title.trim().toLowerCase() === change.affectedChapterTitle.trim().toLowerCase())
        );
        if (target) {
          await targetDb.chapters.put({
            ...target,
            archived: true,
            archivedAt: now,
            updatedAt: now,
          });

          // Flag any pending study tasks referencing the archived chapter rather than deleting user tasks
          const affectedTasks = await targetDb.studyTasks
            .where("chapterId")
            .equals(target.id)
            .filter((t) => t.status === "pending")
            .toArray();
          if (affectedTasks.length > 0) {
            await targetDb.studyTasks.bulkPut(
              affectedTasks.map((t) => ({
                ...t,
                curriculumReviewFlag: true,
                curriculumReviewReason: `Chapter "${target.title}" was archived after CBSE syllabus removal review.`,
                updatedAt: now,
              }))
            );
          }
          detail = `Archived "${target.title}" safely (XP, sessions & mistakes retained; ${affectedTasks.length} pending task(s) flagged for review).`;
        }
      } else if (change.proposedChapter) {
        const existing = allChapters.find(
          (c) =>
            c.subjectId === change.subjectId &&
            (c.canonicalKey === change.proposedChapter!.canonicalKey ||
              c.id === change.proposedChapter!.canonicalKey)
        );
        const maxOrder = allChapters
          .filter((c) => c.subjectId === change.subjectId)
          .reduce((m, c) => Math.max(m, c.order), 0);
        const rec = buildChapterRecordFromExtracted({
          spec: change.proposedChapter,
          academicYear: meta.academicYear,
          order: existing?.order ?? maxOrder + 1,
          existing,
        });
        await targetDb.chapters.put(rec);
        if (!existing) {
          await targetDb.missions.bulkPut(buildDefaultMissionsForNewChapter(rec));
        }
      }

      await targetDb.curriculumPendingUpdates.delete(changeId);
      await targetDb.curriculumUpdateHistory.put({
        id: nextUniqueTxId("hist-app"),
        manifestVersion: meta.latestAvailableVersion ?? meta.localCurriculumVersion ?? "manual",
        changeId: change.id,
        subjectId: change.subjectId,
        changeType: change.changeType,
        category: change.category,
        status: "applied",
        summary: detail,
        oldValue: change.oldValue,
        newValue: change.newValue,
        sourceUrl: change.sourceUrl,
        pageReference: change.pageReference,
        recordedAt: now,
      });

      const [latestChapters, existingDeps] = await Promise.all([
        targetDb.chapters.toArray(),
        targetDb.chapterDependencies.toArray(),
      ]);
      const newDeps = suggestVerifiedDependenciesForChapters(latestChapters, existingDeps);
      if (newDeps.length > 0) {
        await targetDb.chapterDependencies.bulkPut(newDeps);
      }

      return { applied: true, detail };
    }
  );
}

export async function rejectCurriculumUpdate(
  changeId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  const now = new Date().toISOString();
  await targetDb.transaction(
    "rw",
    [
      targetDb.curriculumPendingUpdates,
      targetDb.curriculumUpdateHistory,
      targetDb.curriculumMeta,
    ],
    async () => {
      const change = await targetDb.curriculumPendingUpdates.get(changeId);
      if (!change) return;
      const meta = await targetDb.curriculumMeta.get("main");
      await targetDb.curriculumPendingUpdates.delete(changeId);
      await targetDb.curriculumUpdateHistory.put({
        id: nextUniqueTxId("hist-rej"),
        manifestVersion: meta?.latestAvailableVersion ?? meta?.localCurriculumVersion ?? "manual",
        changeId: change.id,
        subjectId: change.subjectId,
        changeType: change.changeType,
        category: change.category,
        status: "rejected",
        summary: `Rejected by user: ${change.affectedChapterTitle}`,
        oldValue: change.oldValue,
        newValue: change.newValue,
        sourceUrl: change.sourceUrl,
        pageReference: change.pageReference,
        recordedAt: now,
      });
    }
  );
}

export async function recordCurriculumCheckState(
  params: {
    connectionStatus: CurriculumMetaRecord["connectionStatus"];
    manifestUrl: string;
    etag?: string | null;
    error?: string | null;
  },
  targetDb: StudyArcDatabase = db
): Promise<void> {
  const now = new Date().toISOString();
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await targetDb.transaction("rw", [targetDb.curriculumMeta], async () => {
    const current =
      (await targetDb.curriculumMeta.get("main")) ?? createInitialCurriculumMeta();
    await targetDb.curriculumMeta.put({
      ...current,
      connectionStatus: params.connectionStatus,
      lastCheckedAt: now,
      nextScheduledCheckAt: nextWeek,
      lastManifestUrl: params.manifestUrl,
      lastManifestEtag: params.etag ?? current.lastManifestEtag,
      lastError: params.error ?? null,
    });
  });
}

export async function clearTaskCurriculumReviewFlag(
  taskId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.studyTasks.update(taskId, {
    curriculumReviewFlag: false,
    curriculumReviewReason: undefined,
    updatedAt: new Date().toISOString(),
  });
}

