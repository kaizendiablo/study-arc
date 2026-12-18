import type {
  ChapterIdMappingRecord,
  ChapterRecord,
  CurriculumChangeItem,
  CurriculumManifest,
  CurriculumMetaRecord,
  CurriculumUpdateHistoryRecord,
  ExtractedChapterSpec,
  MissionRecord,
  StudyTaskRecord,
  SubjectId,
} from "../types";
import { MILESTONE_LABELS, MILESTONE_XP, deriveStatusFromPercent } from "../utils/gamification";
import { detectCurriculumChanges } from "./changeDetector";
import { OFFICIAL_CBSE_SOURCE_REGISTRY } from "./sourceRegistry";

export function createInitialCurriculumMeta(): CurriculumMetaRecord {
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return {
    id: "main",
    localCurriculumVersion: null,
    latestAvailableVersion: null,
    academicYear: "CBSE 2026–27",
    connectionStatus: "not_checked",
    lastCheckedAt: null,
    lastSuccessfulSyncAt: null,
    nextScheduledCheckAt: nextWeek,
    lastError: null,
    lastManifestUrl: "/curriculum/cbse-manifest.json",
    lastManifestChecksum: null,
    lastManifestEtag: null,
  };
}

export function createInitialSourceFetchStates() {
  return OFFICIAL_CBSE_SOURCE_REGISTRY.map((entry) => ({
    sourceId: entry.id,
    name: entry.name,
    url: entry.url,
    sourceType: entry.sourceType,
    subjectId: entry.subjectId,
    subjectCode: entry.subjectCode,
    status: "pending" as const,
  }));
}

export function buildChapterRecordFromExtracted(params: {
  spec: ExtractedChapterSpec;
  academicYear: string;
  order: number;
  existing?: ChapterRecord;
}): ChapterRecord {
  const { spec, existing } = params;
  const topicTitles = spec.topics.map((t) => t.title).filter(Boolean);
  const subtopicList = spec.topics.flatMap((t) => t.subtopics).filter(Boolean);
  const now = new Date().toISOString();

  return {
    id: existing?.id ?? spec.canonicalKey,
    subjectId: spec.subjectId,
    unit: `${spec.unitCode}: ${spec.unitTitle}`.slice(0, 110),
    title: spec.chapterTitle,
    // NEVER fabricate mastery or completion progress for newly added chapters
    status: existing ? deriveStatusFromPercent(existing.progressPercent) : "Not Started",
    progressPercent: existing ? existing.progressPercent : 0,
    notes: existing?.notes ?? "",
    marksWeight:
      spec.officialWeightage !== null
        ? spec.officialWeightage
        : existing?.marksWeight ?? 0,
    weightageVerified: spec.officialWeightage !== null,
    internalImportance: existing?.internalImportance,
    keyTopics:
      topicTitles.length > 0
        ? topicTitles
        : existing?.keyTopics ?? [spec.unitTitle],
    isPlaceholder: false,
    academicYear: params.academicYear,
    order: existing?.order ?? params.order,
    updatedAt: now,
    originType: "official_cbse",
    canonicalKey: spec.canonicalKey,
    officialUnitCode: spec.unitCode,
    subtopics: subtopicList.slice(0, 30),
    learningObjectives: spec.learningObjectives,
    practicalRequirements: spec.practicalRequirements,
    assessmentComponents: spec.assessmentComponents,
    prescribedBooks: spec.prescribedBooks,
    sourceUrl: spec.sourceUrl,
    sourceDocumentHash: spec.sourceDocumentHash,
    sourcePageReference: spec.pageReference,
    archived: false,
    archivedAt: null,
  };
}

export function buildDefaultMissionsForNewChapter(
  ch: Pick<ChapterRecord, "id" | "subjectId">
): MissionRecord[] {
  const keys = ["concepts", "ncert", "pyqs"] as const;
  return keys.map((key) => ({
    id: `${ch.id}::${key}`,
    chapterId: ch.id,
    subjectId: ch.subjectId,
    key,
    title: MILESTONE_LABELS[key],
    xp: MILESTONE_XP[key],
    completed: false,
    completedAt: null,
  }));
}

export interface ComputedSyncPlan {
  updatedChapters: ChapterRecord[];
  newMissions: MissionRecord[];
  placeholderIdsToRemove: string[];
  pendingApprovalsToStore: CurriculumChangeItem[];
  historyRecordsToAppend: CurriculumUpdateHistoryRecord[];
  flaggedTasksToUpdate: StudyTaskRecord[];
  appliedCount: number;
  awaitingApprovalCount: number;
  rejectedCount: number;
  academicYear: string;
}

/**
 * Pure deterministic planner for syncing an incoming verified CBSE CurriculumManifest
 * against local Dexie state without ever deleting historical progress, XP, or mistakes.
 */
export function computeCurriculumSyncPlan(params: {
  manifest: CurriculumManifest;
  existingChapters: ChapterRecord[];
  existingTasks: StudyTaskRecord[];
  existingHistory: CurriculumUpdateHistoryRecord[];
  existingPending: CurriculumChangeItem[];
  existingMappings: ChapterIdMappingRecord[];
  localAcademicYear: string;
}): ComputedSyncPlan {
  const now = new Date().toISOString();
  const { manifest } = params;

  const alreadyProcessedChangeIds = new Set(
    params.existingHistory
      .filter((h) => h.status === "applied" || h.status === "rejected")
      .map((h) => h.changeId)
  );
  const existingPendingIds = new Set(params.existingPending.map((p) => p.id));

  const report = detectCurriculumChanges({
    localChapters: params.existingChapters,
    localAcademicYear: params.localAcademicYear,
    incomingManifest: manifest,
  });

  const chaptersById = new Map(params.existingChapters.map((c) => [c.id, c]));
  const chaptersByCanonical = new Map<string, ChapterRecord>();
  for (const ch of params.existingChapters) {
    if (ch.canonicalKey) chaptersByCanonical.set(ch.canonicalKey, ch);
  }
  const mappingsByOldId = new Map(
    params.existingMappings.map((m) => [m.oldChapterId, m])
  );

  const updatedChaptersMap = new Map<string, ChapterRecord>();
  const newMissions: MissionRecord[] = [];
  const placeholderIdsToRemove: string[] = [];
  const pendingApprovalsToStore: CurriculumChangeItem[] = [];
  const historyRecordsToAppend: CurriculumUpdateHistoryRecord[] = [];
  const flaggedTasksToUpdate: StudyTaskRecord[] = [];

  let appliedCount = 0;
  let awaitingApprovalCount = 0;
  let rejectedCount = 0;

  // 1. If a subject has verified extracted official CBSE chapters, align existing active non-placeholder chapters
  //    (matching by canonicalKey or normalized title) and remove untouched placeholders for that subject
  const syncedSubjects = new Set<SubjectId>();
  const maxOrderBySubject = new Map<SubjectId, number>();
  for (const ch of params.existingChapters) {
    maxOrderBySubject.set(
      ch.subjectId,
      Math.max(maxOrderBySubject.get(ch.subjectId) ?? 0, ch.order)
    );
  }

  for (const [subjId, subjSyllabus] of Object.entries(manifest.subjects) as Array<
    [SubjectId, NonNullable<CurriculumManifest["subjects"][SubjectId]>]
  >) {
    if (!subjSyllabus || subjSyllabus.chapters.length === 0) continue;
    syncedSubjects.add(subjId);

    // Clean up unedited placeholder slots for subjects receiving official CBSE chapters
    for (const ch of params.existingChapters) {
      if (
        ch.subjectId === subjId &&
        ch.isPlaceholder &&
        !ch.archived &&
        ch.progressPercent === 0 &&
        ch.status === "Not Started" &&
        !ch.notes.trim()
      ) {
        placeholderIdsToRemove.push(ch.id);
      }
    }

    // Update official metadata on exact matched chapters (keeping user status, progressPercent, notes intact)
    for (const spec of subjSyllabus.chapters) {
      const existing =
        chaptersByCanonical.get(spec.canonicalKey) ??
        chaptersById.get(spec.canonicalKey) ??
        params.existingChapters.find(
          (c) =>
            c.subjectId === subjId &&
            !c.isPlaceholder &&
            !c.archived &&
            c.title.trim().toLowerCase() === spec.chapterTitle.trim().toLowerCase()
        );

      if (existing) {
        const refreshed = buildChapterRecordFromExtracted({
          spec,
          academicYear: manifest.academicYear,
          order: existing.order,
          existing,
        });
        updatedChaptersMap.set(refreshed.id, refreshed);
      }
    }
  }

  // 2. Process Category A / B / C changes deterministically
  for (const change of report.changes) {
    if (alreadyProcessedChangeIds.has(change.id)) {
      continue;
    }

    if (change.category === "C") {
      rejectedCount += 1;
      historyRecordsToAppend.push({
        id: `hist-${change.id}-${manifest.manifestVersion}`,
        manifestVersion: manifest.manifestVersion,
        changeId: change.id,
        subjectId: change.subjectId,
        changeType: change.changeType,
        category: "C",
        status: "rejected",
        summary: change.affectedChapterTitle,
        oldValue: change.oldValue,
        newValue: change.newValue,
        sourceUrl: change.sourceUrl,
        pageReference: change.pageReference,
        recordedAt: now,
      });
      continue;
    }

    if (change.category === "B") {
      if (!existingPendingIds.has(change.id)) {
        pendingApprovalsToStore.push({
          ...change,
          status: "awaiting_approval",
        });
        awaitingApprovalCount += 1;
        historyRecordsToAppend.push({
          id: `hist-pending-${change.id}-${manifest.manifestVersion}`,
          manifestVersion: manifest.manifestVersion,
          changeId: change.id,
          subjectId: change.subjectId,
          changeType: change.changeType,
          category: "B",
          status: "awaiting_approval",
          summary: `${change.affectedChapterTitle} (${change.changeType.replace(/_/g, " ")})`,
          oldValue: change.oldValue,
          newValue: change.newValue,
          sourceUrl: change.sourceUrl,
          pageReference: change.pageReference,
          recordedAt: now,
        });
      }
      continue;
    }

    // Category A — Verified auto-applicable changes
    if (change.changeType === "new_chapter" && change.proposedChapter) {
      const spec = change.proposedChapter;
      const existing =
        chaptersByCanonical.get(spec.canonicalKey) ??
        chaptersById.get(spec.canonicalKey);
      if (!existing && !updatedChaptersMap.has(spec.canonicalKey)) {
        const nextOrder = (maxOrderBySubject.get(spec.subjectId) ?? 0) + 1;
        maxOrderBySubject.set(spec.subjectId, nextOrder);
        const created = buildChapterRecordFromExtracted({
          spec,
          academicYear: manifest.academicYear,
          order: nextOrder,
        });
        updatedChaptersMap.set(created.id, created);
        newMissions.push(...buildDefaultMissionsForNewChapter(created));
      }
    } else if (
      (change.changeType === "topics_changed" || change.changeType === "weightage_changed") &&
      change.proposedChapter
    ) {
      const spec = change.proposedChapter;
      const existing =
        chaptersByCanonical.get(spec.canonicalKey) ??
        chaptersById.get(spec.canonicalKey) ??
        updatedChaptersMap.get(spec.canonicalKey);
      if (existing) {
        updatedChaptersMap.set(
          existing.id,
          buildChapterRecordFromExtracted({
            spec,
            academicYear: manifest.academicYear,
            order: existing.order,
            existing,
          })
        );
      }

      // Flag pending study tasks referencing this chapter so student can review updated scope
      for (const task of params.existingTasks) {
        const resolvedChapterId =
          mappingsByOldId.get(task.chapterId)?.newChapterId ?? task.chapterId;
        if (
          task.status === "pending" &&
          existing &&
          resolvedChapterId === existing.id &&
          !task.curriculumReviewFlag &&
          !flaggedTasksToUpdate.some((f) => f.id === task.id)
        ) {
          flaggedTasksToUpdate.push({
            ...task,
            curriculumReviewFlag: true,
            curriculumReviewReason: `CBSE updated "${existing.title}" (${change.changeType === "weightage_changed" ? change.newValue : "topic scope updated"}).`,
            updatedAt: now,
          });
        }
      }
    }

    appliedCount += 1;
    historyRecordsToAppend.push({
      id: `hist-applied-${change.id}-${manifest.manifestVersion}`,
      manifestVersion: manifest.manifestVersion,
      changeId: change.id,
      subjectId: change.subjectId,
      changeType: change.changeType,
      category: "A",
      status: "applied",
      summary: change.affectedChapterTitle,
      oldValue: change.oldValue,
      newValue: change.newValue,
      sourceUrl: change.sourceUrl,
      pageReference: change.pageReference,
      recordedAt: now,
    });
  }

  return {
    updatedChapters: Array.from(updatedChaptersMap.values()),
    newMissions,
    placeholderIdsToRemove,
    pendingApprovalsToStore,
    historyRecordsToAppend,
    flaggedTasksToUpdate,
    appliedCount,
    awaitingApprovalCount,
    rejectedCount,
    academicYear: manifest.academicYear,
  };
}
