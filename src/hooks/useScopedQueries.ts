import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/studyArcDb";
import { createInitialSourceFetchStates } from "../curriculum/curriculumSyncEngine";
import { createDefaultWeeklyAvailabilityProfile } from "../planner/availabilityEngine";
import type {
  AcademicProgressionHistoryRecord,
  ChapterIdMappingRecord,
  CurriculumChangeItem,
  CurriculumUpdateHistoryRecord,
  DailyAvailabilityRecord,
  MissionRecord,
  QuestionRecord,
  ScheduleRecommendationRecord,
  SourceFetchState,
  StudyTaskRecord,
  WeeklyAvailabilityProfileRecord,
  XpTransactionRecord,
} from "../types";

const EMPTY_TASKS: StudyTaskRecord[] = [];
const EMPTY_XP_TX: XpTransactionRecord[] = [];
const EMPTY_MISSIONS: MissionRecord[] = [];
const EMPTY_QUESTIONS: QuestionRecord[] = [];
const EMPTY_PROGRESSION_HISTORY: AcademicProgressionHistoryRecord[] = [];
const EMPTY_RECOMMENDATIONS: ScheduleRecommendationRecord[] = [];
const EMPTY_DAILY_AVAILABILITY: DailyAvailabilityRecord[] = [];
const EMPTY_PENDING_UPDATES: CurriculumChangeItem[] = [];
const EMPTY_UPDATE_HISTORY: CurriculumUpdateHistoryRecord[] = [];
const EMPTY_CHAPTER_MAPPINGS: ChapterIdMappingRecord[] = [];

const DEFAULT_CURRICULUM_SOURCES: SourceFetchState[] = createInitialSourceFetchStates();
const DEFAULT_WEEKLY_AVAILABILITY: WeeklyAvailabilityProfileRecord =
  createDefaultWeeklyAvailabilityProfile();

/** Subscribes to studyTasks only while the consuming view is mounted. */
export function useStudyTasks(): StudyTaskRecord[] {
  return useLiveQuery(() => db.studyTasks.toArray(), [], EMPTY_TASKS) ?? EMPTY_TASKS;
}

/** Subscribes to XP transactions only while Overview or Profile is mounted. */
export function useXpTransactions(): XpTransactionRecord[] {
  return (
    useLiveQuery(
      () => db.xpTransactions.orderBy("createdAt").reverse().toArray(),
      [],
      EMPTY_XP_TX
    ) ?? EMPTY_XP_TX
  );
}

/** Subscribes to chapter missions only while Syllabus is mounted. */
export function useMissions(): MissionRecord[] {
  return useLiveQuery(() => db.missions.toArray(), [], EMPTY_MISSIONS) ?? EMPTY_MISSIONS;
}

/** Subscribes to the question bank only while Syllabus or Question Forge is mounted. */
export function useQuestionBank(): QuestionRecord[] {
  return (
    useLiveQuery(
      () => db.questions.orderBy("createdAt").reverse().toArray(),
      [],
      EMPTY_QUESTIONS
    ) ?? EMPTY_QUESTIONS
  );
}

/** Subscribes to progression history only while Academic Level or Profile is mounted. */
export function useProgressionHistory(): AcademicProgressionHistoryRecord[] {
  return (
    useLiveQuery(
      () => db.academicProgressionHistory.orderBy("achievedAt").reverse().toArray(),
      [],
      EMPTY_PROGRESSION_HISTORY
    ) ?? EMPTY_PROGRESSION_HISTORY
  );
}

/** Subscribes to planner recommendations & availability tables only while Planner is mounted. */
export function usePlannerScopedData(): {
  tasks: StudyTaskRecord[];
  recommendations: ScheduleRecommendationRecord[];
  dailyAvailabilityRecords: DailyAvailabilityRecord[];
  weeklyProfile: WeeklyAvailabilityProfileRecord;
} {
  const tasks = useStudyTasks();
  const recommendations =
    useLiveQuery(
      () => db.scheduleRecommendations.orderBy("createdAt").reverse().toArray(),
      [],
      EMPTY_RECOMMENDATIONS
    ) ?? EMPTY_RECOMMENDATIONS;
  const dailyAvailabilityRecords =
    useLiveQuery(
      () => db.dailyAvailability.toArray(),
      [],
      EMPTY_DAILY_AVAILABILITY
    ) ?? EMPTY_DAILY_AVAILABILITY;
  const weeklyProfile =
    useLiveQuery(
      () => db.weeklyAvailability.get("main"),
      [],
      DEFAULT_WEEKLY_AVAILABILITY
    ) ?? DEFAULT_WEEKLY_AVAILABILITY;

  return {
    tasks,
    recommendations,
    dailyAvailabilityRecords,
    weeklyProfile,
  };
}

/** Subscribes to curriculum sync detail tables only while Curriculum Sync view is mounted. */
export function useCurriculumScopedData(): {
  sources: SourceFetchState[];
  pendingUpdates: CurriculumChangeItem[];
  updateHistory: CurriculumUpdateHistoryRecord[];
  chapterMappings: ChapterIdMappingRecord[];
} {
  const sources =
    useLiveQuery(
      () => db.curriculumSources.toArray(),
      [],
      DEFAULT_CURRICULUM_SOURCES
    ) ?? DEFAULT_CURRICULUM_SOURCES;
  const pendingUpdates =
    useLiveQuery(
      () =>
        db.curriculumPendingUpdates
          .toArray()
          .then((rows) =>
            rows.sort((a, b) =>
              (b.detectedAt ?? "").localeCompare(a.detectedAt ?? "")
            )
          ),
      [],
      EMPTY_PENDING_UPDATES
    ) ?? EMPTY_PENDING_UPDATES;
  const updateHistory =
    useLiveQuery(
      () =>
        db.curriculumUpdateHistory
          .toArray()
          .then((rows) =>
            rows.sort((a, b) =>
              (b.recordedAt ?? "").localeCompare(a.recordedAt ?? "")
            )
          ),
      [],
      EMPTY_UPDATE_HISTORY
    ) ?? EMPTY_UPDATE_HISTORY;
  const chapterMappings =
    useLiveQuery(
      () =>
        db.chapterIdMappings
          .toArray()
          .then((rows) =>
            rows.sort((a, b) =>
              (b.mappedAt ?? "").localeCompare(a.mappedAt ?? "")
            )
          ),
      [],
      EMPTY_CHAPTER_MAPPINGS
    ) ?? EMPTY_CHAPTER_MAPPINGS;

  return {
    sources,
    pendingUpdates,
    updateHistory,
    chapterMappings,
  };
}
