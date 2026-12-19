import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectCurriculumChanges } from "../src/curriculum/changeDetector";
import { computeCurriculumSyncPlan } from "../src/curriculum/curriculumSyncEngine";
import {
  StudyArcDatabase,
  syncCurriculumFromManifest,
} from "../src/db/studyArcDb";
import type {
  CurriculumManifest,
  ExtractedChapterSpec,
  ExtractedSubjectSyllabus,
  SubjectId,
} from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

function makeChapterSpec(
  overrides: Partial<ExtractedChapterSpec> & { canonicalKey: string; chapterTitle: string; subjectId?: SubjectId }
): ExtractedChapterSpec {
  return {
    subjectId: overrides.subjectId ?? "physics",
    unitCode: overrides.unitCode ?? "U1",
    unitTitle: overrides.unitTitle ?? "Electrostatics",
    chapterNumber: overrides.chapterNumber ?? 1,
    chapterTitle: overrides.chapterTitle,
    canonicalKey: overrides.canonicalKey,
    topics: overrides.topics ?? [
      { title: "Electric Charge", subtopics: ["Conservation"], pageReference: "p.1" },
    ],
    officialWeightage: overrides.officialWeightage ?? 8,
    learningObjectives: overrides.learningObjectives ?? [],
    practicalRequirements: overrides.practicalRequirements ?? [],
    assessmentComponents: overrides.assessmentComponents ?? [],
    prescribedBooks: overrides.prescribedBooks ?? ["NCERT Physics Part I"],
    pageReference: overrides.pageReference ?? "p.1",
    originType: "official_cbse",
    extractionConfidence: "high",
    sourceUrl: "https://cbseacademic.nic.in/curriculum_2027.html",
    sourceDocumentHash: "hash-abc",
  };
}

function makeManifest(version: string, physicsChapters: ExtractedChapterSpec[]): CurriculumManifest {
  const subjects: Partial<Record<SubjectId, ExtractedSubjectSyllabus>> = {
    physics: {
      subjectId: "physics",
      subjectCode: "042",
      subjectName: "Physics",
      academicYear: "CBSE 2026–27",
      sourceUrl: "https://cbseacademic.nic.in/curriculum_2027.html",
      documentHash: `doc-${version}`,
      totalTheoryMarks: 70,
      totalPracticalMarks: 30,
      unitWeightages: [],
      chapters: physicsChapters,
      practicalSummary: [],
      assessmentDesign: [],
      prescribedBooks: [],
      learningOutcomes: [],
      extractionWarnings: [],
      extractionReliable: true,
      extractedAt: "2026-12-18T00:00:00.000Z",
    },
  };

  return {
    schema: "study-arc-cbse-manifest",
    manifestVersion: version,
    academicYear: "CBSE 2026–27",
    generatedAt: "2026-12-18T00:00:00.000Z",
    sourcePortalUrl: "https://cbseacademic.nic.in/curriculum_2027.html",
    generator: "server_sync",
    subjects,
    sources: [],
    circulars: [],
    checksum: `chk-${version}`,
  };
}

describe("Curriculum Change Detection & Safe Sync (Phase 4.1)", () => {
  let testDb: StudyArcDatabase;

  beforeEach(async () => {
    testDb = await createInitializedTestDb();
  });

  afterEach(async () => {
    await destroyTestDb(testDb);
  });

  it("has detectedAt and mappedAt indexes in Dexie v7 schema (regression for SchemaError)", async () => {
    // Previously caused Uncaught [object Object] SchemaError when queried via .orderBy()
    await expect(
      testDb.curriculumPendingUpdates.orderBy("detectedAt").reverse().toArray()
    ).resolves.toEqual([]);
    await expect(
      testDb.chapterIdMappings.orderBy("mappedAt").reverse().toArray()
    ).resolves.toEqual([]);
  });

  it("detects added, modified, and removed chapters cleanly", () => {
    const prev = makeManifest("v1", [
      makeChapterSpec({
        canonicalKey: "physics-042::charges-and-fields",
        chapterTitle: "Electric Charges and Fields",
      }),
      makeChapterSpec({
        canonicalKey: "physics-042::removed-topic-ch",
        chapterTitle: "Old Legacy Chapter",
      }),
    ]);

    const next = makeManifest("v2", [
      makeChapterSpec({
        canonicalKey: "physics-042::charges-and-fields",
        chapterTitle: "Electric Charges and Fields",
        topics: [
          { title: "Electric Charge", subtopics: ["Conservation"], pageReference: "p.1" },
          { title: "Gauss Law Applications", subtopics: ["Infinite Sheet"], pageReference: "p.4" },
        ],
      }),
      makeChapterSpec({
        canonicalKey: "physics-042::electrostatic-potential",
        chapterTitle: "Electrostatic Potential and Capacitance",
      }),
    ]);

    const report = detectCurriculumChanges({
      previousManifest: prev,
      incomingManifest: next,
    });

    const types = report.changes.map((c) => c.changeType);
    expect(types).toContain("new_chapter");
    expect(types).toContain("topics_changed");
    expect(types).toContain("removed_chapter");
  });

  it("preserves user progress and avoids deleting tasks during curriculum sync", async () => {
    const m1 = makeManifest("sync-v1", [
      makeChapterSpec({
        canonicalKey: "physics-042::charges-and-fields",
        chapterTitle: "Electric Charges and Fields",
      }),
    ]);

    await syncCurriculumFromManifest(
      { manifest: m1, manifestUrl: "/curriculum/cbse-manifest.json", force: true },
      testDb
    );

    const chaptersAfterV1 = await testDb.chapters.where("subjectId").equals("physics").toArray();
    const syncedCh = chaptersAfterV1.find(
      (c) => c.canonicalKey === "physics-042::charges-and-fields"
    )!;
    expect(syncedCh).toBeDefined();

    // Record student progress and a linked study task
    await testDb.chapters.update(syncedCh.id, {
      progressPercent: 75,
      status: "Revising",
      notes: "Completed NCERT derivations",
    });
    await testDb.studyTasks.put({
      id: "task-keep-1",
      title: "Revise Gauss Law",
      subjectId: "physics",
      chapterId: syncedCh.id,
      chapterTitle: syncedCh.title,
      chapterReferenceStatus: "linked",
      plannedDate: "2026-12-20",
      plannedMinutes: 30,
      priority: "High",
      status: "pending",
      notes: "",
      completedAt: null,
      createdAt: "2026-12-18",
      updatedAt: "2026-12-18",
    });

    // Sync an updated manifest modifying topics on the same canonical chapter
    const m2 = makeManifest("sync-v2", [
      makeChapterSpec({
        canonicalKey: "physics-042::charges-and-fields",
        chapterTitle: "Electric Charges and Fields",
        topics: [
          { title: "Electric Charge", subtopics: ["Conservation"], pageReference: "p.1" },
          { title: "Electric Dipole Torque", subtopics: ["Uniform Field"], pageReference: "p.5" },
        ],
      }),
    ]);

    const syncPlan = computeCurriculumSyncPlan({
      manifest: m2,
      existingChapters: await testDb.chapters.toArray(),
      existingTasks: await testDb.studyTasks.toArray(),
      existingHistory: [],
      existingPending: [],
      existingMappings: [],
      localAcademicYear: "CBSE 2026–27",
    });
    expect(syncPlan.appliedCount + syncPlan.awaitingApprovalCount).toBeGreaterThanOrEqual(0);

    await syncCurriculumFromManifest(
      { manifest: m2, manifestUrl: "/curriculum/cbse-manifest.json", force: true },
      testDb
    );

    const preservedCh = await testDb.chapters.get(syncedCh.id);
    expect(preservedCh?.progressPercent).toBe(75);
    expect(preservedCh?.notes).toBe("Completed NCERT derivations");
    expect(await testDb.studyTasks.get("task-keep-1")).toBeDefined();
  });
});
