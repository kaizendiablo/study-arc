import { ACADEMIC_YEAR } from "../data/curriculum";
import type {
  ChapterRecord,
  ChapterStatus,
  CurriculumManifest,
  CurriculumMetaRecord,
  SubjectId,
} from "../types";
import {
  defaultPercentForStatus,
  deriveStatusFromPercent,
} from "../utils/gamification";
import { suggestVerifiedDependenciesForChapters } from "../academic/curriculumGraph";
import {
  buildChapterRecordFromExtracted,
  buildDefaultMissionsForNewChapter,
  computeCurriculumSyncPlan,
  createInitialCurriculumMeta,
} from "../curriculum/curriculumSyncEngine";
import {
  createMissionsForChapter,
  nextUniqueTxId,
  UNAVAILABLE_CHAPTER_ID,
} from "./helpers";
import { db, type StudyArcDatabase } from "./schema";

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
