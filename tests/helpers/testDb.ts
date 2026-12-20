import { StudyArcDatabase, initializeStudyDatabase } from "../../src/db/studyArcDb";
import { buildCentralAcademicSnapshot } from "../../src/academic/academicEngine";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../../src/academic/academicProgression";
import { SUBJECTS, buildPlaceholderChapters } from "../../src/data/curriculum";
import { loadPreferences } from "../../src/utils/gamification";
import type {
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  ProgressRecord,
  QuestionAttemptRecord,
  RevisionItemRecord,
  StudyTaskRecord,
} from "../../src/types";

let dbSeq = 0;

export function createIsolatedDbName(prefix = "study_arc_test"): string {
  dbSeq += 1;
  return `${prefix}_${Date.now()}_${dbSeq}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function createInitializedTestDb(): Promise<StudyArcDatabase> {
  const name = createIsolatedDbName();
  const testDb = new StudyArcDatabase(name);
  await initializeStudyDatabase(testDb);
  return testDb;
}

export async function destroyTestDb(testDb: StudyArcDatabase): Promise<void> {
  const name = testDb.name;
  try {
    if (testDb.isOpen()) {
      testDb.close();
    }
  } finally {
    await testDb.delete().catch(() => undefined);
    // Extra safety if handle was closed early
    if (typeof indexedDB !== "undefined") {
      await new Promise<void>((resolve) => {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => resolve();
        req.onerror = () => resolve();
        req.onblocked = () => resolve();
      });
    }
  }
}

export function buildTestChapters(): ChapterRecord[] {
  const base = buildPlaceholderChapters();
  base[0] = {
    ...base[0],
    progressPercent: 40,
    status: "Learning",
    marksWeight: 8,
    weightageVerified: true,
    internalImportance: "Core",
  };
  base[1] = {
    ...base[1],
    progressPercent: 20,
    status: "Weak",
    marksWeight: 6,
    weightageVerified: true,
    internalImportance: "High",
  };
  return base;
}

export function buildTestSnapshot(params?: {
  todayIso?: string;
  chapters?: ChapterRecord[];
  tasks?: StudyTaskRecord[];
  revisions?: RevisionItemRecord[];
  mistakes?: MistakeRecord[];
  exams?: ExamEventRecord[];
  questionAttempts?: QuestionAttemptRecord[];
  xp?: number;
}) {
  const todayIso = params?.todayIso ?? "2026-12-18";
  const progress: ProgressRecord = {
    id: "main",
    xp: params?.xp ?? 450,
    streakDays: 3,
    longestStreakDays: 5,
    lastStudyDate: "2026-12-17",
    schemaVersion: 8,
    activities: [],
    updatedAt: new Date().toISOString(),
  };

  return buildCentralAcademicSnapshot({
    profile: createDefaultStudentProfile(180),
    policy: createDefaultProgressionPolicy(),
    subjects: SUBJECTS,
    chapters: params?.chapters ?? buildTestChapters(),
    dependencies: [],
    unlocks: [],
    questions: [],
    questionAttempts: params?.questionAttempts ?? [],
    assessmentResults: [],
    mistakes: params?.mistakes ?? [],
    sessions: [],
    revisions: params?.revisions ?? [],
    practiceLogs: [],
    tasks: params?.tasks ?? [],
    exams: params?.exams ?? [],
    progress,
    preferences: loadPreferences(),
    todayIso,
  });
}
