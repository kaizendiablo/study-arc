import {
  SUBJECTS,
  buildPlaceholderChapters,
  isValidSubjectId,
} from "../data/curriculum";
import type { MissionRecord, ProgressRecord, StudySessionLog } from "../types";
import {
  LEGACY_STORAGE_KEY,
  loadPreferences,
  savePreferences,
} from "../utils/gamification";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "../academic/academicProgression";
import {
  createInitialCurriculumMeta,
  createInitialSourceFetchStates,
} from "../curriculum/curriculumSyncEngine";
import { createDefaultWeeklyAvailabilityProfile } from "../planner/availabilityEngine";
import { STARTER_LOCAL_QUESTIONS } from "../questions/questionRepository";
import {
  createEmptyProgressRecord,
  createMissionsForChapter,
  reconcileStudySessions,
} from "./helpers";
import {
  CURRENT_SCHEMA_VERSION,
  db,
  reconcileStudySessionsInDb,
  type StudyArcDatabase,
} from "./schema";
import { syncStreakAndGoalsInTx } from "./xp";

let initPromise: Promise<void> | null = null;

export async function waitForActiveDbInit(targetDb: StudyArcDatabase): Promise<void> {
  if (targetDb === db && initPromise) {
    await initPromise.catch(() => undefined);
  }
}

export function clearDbInitLock(targetDb: StudyArcDatabase): void {
  if (targetDb === db) {
    initPromise = null;
  }
}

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
      } else if ((prog.schemaVersion ?? 0) < CURRENT_SCHEMA_VERSION) {
        await targetDb.progress.put({
          ...prog,
          schemaVersion: CURRENT_SCHEMA_VERSION,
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
          schemaVersion: CURRENT_SCHEMA_VERSION,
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
