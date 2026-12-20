import type {
  DailyAvailabilityRecord,
  ProposedScheduleBlock,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import { getTodayIso } from "../utils/gamification";
import {
  isValidIsoCalendarDate,
  nextUniqueTxId,
  sanitizePlannedMinutes,
  UNAVAILABLE_CHAPTER_ID,
} from "./helpers";
import { db, type StudyArcDatabase } from "./schema";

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
