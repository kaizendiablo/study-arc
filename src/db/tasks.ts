import { getSubjectById } from "../data/curriculum";
import type {
  StudyTaskRecord,
  SubjectId,
  TaskPriority,
  XpTransactionRecord,
} from "../types";
import { getTodayIso } from "../utils/gamification";
import { calculateTaskCompletionXp } from "../utils/xpEngine";
import {
  createEmptyProgressRecord,
  isValidIsoCalendarDate,
  nextUniqueTxId,
  sanitizePlannedMinutes,
  UNAVAILABLE_CHAPTER_ID,
} from "./helpers";
import { db, type StudyArcDatabase } from "./schema";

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
