import type {
  ChapterDependencyRecord,
  ChapterRecord,
  PrerequisiteUnlockRecord,
} from "../types";

export interface PrerequisiteRequirementDetail {
  dependency: ChapterDependencyRecord;
  prerequisiteChapter: ChapterRecord | null;
  satisfied: boolean;
  satisfiedVia:
    | "prerequisite_mastered"
    | "diagnostic"
    | "manual_override"
    | "unverified_not_enforced"
    | null;
  unlockRecord: PrerequisiteUnlockRecord | null;
}

export interface ChapterPrerequisiteEvaluation {
  chapterId: string;
  isLocked: boolean;
  hasDependencies: boolean;
  hasUnverifiedDependencies: boolean;
  requirements: PrerequisiteRequirementDetail[];
  missingRequirements: PrerequisiteRequirementDetail[];
  dependentChapters: ChapterRecord[];
  unlockRecords: PrerequisiteUnlockRecord[];
  overridden: boolean;
}

export function evaluateChapterPrerequisites(params: {
  chapters: ChapterRecord[];
  dependencies: ChapterDependencyRecord[];
  unlocks: PrerequisiteUnlockRecord[];
}): Map<string, ChapterPrerequisiteEvaluation> {
  const chaptersById = new Map(params.chapters.map((c) => [c.id, c]));
  const unlocksByPair = new Map<string, PrerequisiteUnlockRecord>();
  for (const u of params.unlocks) {
    const key = `${u.chapterId}::${u.prerequisiteChapterId}`;
    const existing = unlocksByPair.get(key);
    // Prefer diagnostic or prerequisite_mastered over manual_override if multiple exist
    if (
      !existing ||
      existing.method === "manual_override" ||
      u.unlockedAt > existing.unlockedAt
    ) {
      unlocksByPair.set(key, u);
    }
  }

  const depsByChapter = new Map<string, ChapterDependencyRecord[]>();
  const dependentsByPrereq = new Map<string, ChapterRecord[]>();

  for (const dep of params.dependencies) {
    const list = depsByChapter.get(dep.chapterId) ?? [];
    list.push(dep);
    depsByChapter.set(dep.chapterId, list);

    const dependentCh = chaptersById.get(dep.chapterId);
    if (dependentCh) {
      const depList = dependentsByPrereq.get(dep.prerequisiteChapterId) ?? [];
      if (!depList.some((c) => c.id === dependentCh.id)) {
        depList.push(dependentCh);
      }
      dependentsByPrereq.set(dep.prerequisiteChapterId, depList);
    }
  }

  const result = new Map<string, ChapterPrerequisiteEvaluation>();

  for (const chapter of params.chapters) {
    const edges = depsByChapter.get(chapter.id) ?? [];
    const requirements: PrerequisiteRequirementDetail[] = [];
    const chapterUnlocks: PrerequisiteUnlockRecord[] = [];
    let hasUnverifiedDependencies = false;

    for (const dep of edges) {
      const prereqCh = chaptersById.get(dep.prerequisiteChapterId) ?? null;
      const unlockRec =
        unlocksByPair.get(`${chapter.id}::${dep.prerequisiteChapterId}`) ?? null;
      if (unlockRec) chapterUnlocks.push(unlockRec);

      // CRITICAL RULE (Part 3): Where dependency data is missing or uncertain,
      // mark it as unverified and do NOT impose an automatic lock.
      if (!dep.verified || !prereqCh || prereqCh.isPlaceholder || chapter.isPlaceholder) {
        hasUnverifiedDependencies = true;
        requirements.push({
          dependency: dep,
          prerequisiteChapter: prereqCh,
          satisfied: true,
          satisfiedVia: "unverified_not_enforced",
          unlockRecord: unlockRec,
        });
        continue;
      }

      if (dep.strength === "recommended") {
        requirements.push({
          dependency: dep,
          prerequisiteChapter: prereqCh,
          satisfied: true,
          satisfiedVia:
            prereqCh.status === "Mastered"
              ? "prerequisite_mastered"
              : unlockRec?.method ?? "unverified_not_enforced",
          unlockRecord: unlockRec,
        });
        continue;
      }

      if (prereqCh.status === "Mastered" || prereqCh.progressPercent >= 100) {
        requirements.push({
          dependency: dep,
          prerequisiteChapter: prereqCh,
          satisfied: true,
          satisfiedVia: "prerequisite_mastered",
          unlockRecord: unlockRec,
        });
      } else if (
        unlockRec &&
        (unlockRec.method === "diagnostic" ||
          unlockRec.method === "prerequisite_mastered" ||
          unlockRec.method === "manual_override")
      ) {
        requirements.push({
          dependency: dep,
          prerequisiteChapter: prereqCh,
          satisfied: true,
          satisfiedVia: unlockRec.method,
          unlockRecord: unlockRec,
        });
      } else {
        requirements.push({
          dependency: dep,
          prerequisiteChapter: prereqCh,
          satisfied: false,
          satisfiedVia: null,
          unlockRecord: null,
        });
      }
    }

    const missingRequirements = requirements.filter((r) => !r.satisfied);
    const isLocked = missingRequirements.length > 0;
    const overridden = requirements.some(
      (r) => r.satisfiedVia === "manual_override"
    );

    result.set(chapter.id, {
      chapterId: chapter.id,
      isLocked,
      hasDependencies: edges.length > 0,
      hasUnverifiedDependencies,
      requirements,
      missingRequirements,
      dependentChapters: dependentsByPrereq.get(chapter.id) ?? [],
      unlockRecords: chapterUnlocks,
      overridden,
    });
  }

  return result;
}
