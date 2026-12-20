import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  createPyqPaper,
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  syncOfficialPyqCatalogueToDb,
} from "../src/db/studyArcDb";
import {
  discoverAcademicSamplePaperLinksFromHtml,
  discoverOfficialMarkingSchemeLinksFromHtml,
  discoverOfficialPyqLinksFromHtml,
  matchTargetSubjectFromHref,
} from "../src/pyq/officialCbseDiscovery";
import { extractQuestionsFromOfficialPdfPages } from "../src/pyq/officialPdfQuestionParser";
import {
  buildCatalogueInventoryAndSummary,
  extractSingleOfficialPdf,
  probeOfficialDocument,
} from "../src/pyq/officialPyqSync";
import { buildPyqPracticeSelection } from "../src/pyq/pyqRepository";
import { isAuthoritativeCbseUrl } from "../src/curriculum/sourceRegistry";
import { loadPreferences } from "../src/utils/gamification";
import type { OfficialPyqCatalogue, PyqPaperRecord } from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

describe("P5.7.1 — Automatic Official CBSE PYQ Library", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("maps official CBSE Class XII filenames accurately and excludes non-target / Class X / unofficial URLs", () => {
    expect(matchTargetSubjectFromHref("question-paper/2022/XII/Eng_Core.zip")).toBe("english");
    expect(matchTargetSubjectFromHref("question-paper/2022/XII/Phy_Edu.zip")).toBe("physical_education");
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/75_Physical%20Education.pdf")).toBe("physical_education");
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/91_COMPUTER_SCIENCE.pdf")).toBe("computer_science");
    expect(matchTargetSubjectFromHref("question-paper/2022/XII/Math.zip")).toBe("mathematics");
    expect(matchTargetSubjectFromHref("question-paper/2023/XII/MATHEMATICS.zip")).toBe("mathematics");
    expect(matchTargetSubjectFromHref("question-paper/2024/XII/CHEMISTRY.zip")).toBe("chemistry");
    expect(matchTargetSubjectFromHref("question-paper/2026/XII/Physics.zip")).toBe("physics");

    // Must exclude similarly named non-target subjects
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/Applied_Mathematics.zip")).toBeNull();
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/English_Elective.zip")).toBeNull();
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/369_Physical_Activity_Trainer.pdf")).toBeNull();
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/349_SHORTHAND_ENGLISH.pdf")).toBeNull();
    expect(matchTargetSubjectFromHref("question-paper/2025/XII/341_Typography_Computer_Applications.pdf")).toBeNull();

    const html = `
      <a href="question-paper/2025/XII/PHYSICS.zip">Physics Main</a>
      <a href="question-paper/2025/XII/PHYSICS.zip">Physics Duplicate</a>
      <a href="question-paper/2025-COMPTT/XII/Physics.zip">Physics Comptt</a>
      <a href="question-paper/2025/X/Mathematics.zip">Class X</a>
      <a href="https://unofficial.example.com/question-paper/2025/XII/PHYSICS.zip">Unofficial</a>
      <a href="question-paper/2021/XII/PHYSICS.zip">Too Old</a>
      <a href="question-paper/2025/XII/Applied_Mathematics.zip">Applied Math</a>
    `;

    const found = discoverOfficialPyqLinksFromHtml(html);
    expect(found).toHaveLength(2); // Deduplicated + main + comptt only
    expect(found.map((f) => f.examType)).toEqual(["main_board", "compartment"]);
    expect(found.every((f) => f.year === 2025 && f.subjectId === "physics")).toBe(true);
    expect(found.every((f) => isAuthoritativeCbseUrl(f.url))).toBe(true);

    // Deterministic IDs prevent duplicates across repeat runs
    const foundAgain = discoverOfficialPyqLinksFromHtml(html);
    expect(foundAgain.map((f) => f.id)).toEqual(found.map((f) => f.id));

    const msHtml = `
      <a href="marking-scheme/2025/XII/PHYSICS.zip">MS Main</a>
      <a href="marking-scheme/2025-COMPTT/XII/Physics.zip">MS Comptt</a>
    `;
    const msFound = discoverOfficialMarkingSchemeLinksFromHtml(msHtml);
    expect(msFound).toHaveLength(2);
    expect(msFound.map((m) => m.examType).sort()).toEqual(["compartment", "main_board"]);

    const sqpHtml = `
      <tr><td>Mathematics</td><td><a href="/web_material/SQP/ClassXII_2025_26/Maths-SQP.pdf">SQP</a></td></tr>
      <tr><td>Mathematics</td><td><a href="/web_material/SQP/ClassXII_2025_26/MathsVIC-SQP.pdf">VIC</a></td></tr>
      <tr><td>Applied Mathematics</td><td><a href="/web_material/SQP/ClassXII_2025_26/AppliedMaths-SQP.pdf">Applied</a></td></tr>
    `;
    const sqps = discoverAcademicSamplePaperLinksFromHtml(
      sqpHtml,
      "https://cbseacademic.nic.in/SQP_CLASSXII_2025-26.html",
      "2025-26",
      2026
    );
    expect(sqps).toHaveLength(1);
    expect(sqps[0].collectionType).toBe("sample_paper");
    expect(sqps[0].subjectId).toBe("mathematics");
  });

  it("extracts verbatim English questions with metadata, options, marks, and internal choices, while flagging scanned PDFs for review", () => {
    const pages = [
      {
        pageNumber: 1,
        text: `
Q.P. Code 75
SET - 4
Series ABC/1
Maximum Marks : 70
Time allowed : 3 hours
`,
      },
      {
        pageNumber: 3,
        text: `
General Instructions :
(i) The question paper consists of 5 sections.
SECTION – A
(All Questions are compulsory.)
1. Which one of the following is a post-competition responsibility of the technical committee ? 1
(A) Requisition to purchase equipment
(B) Arrangement of equipment and stationery
(C) Arrangement of officials
(D) Maintenance of the field
2. Which of the following is an objective of Intramural tournaments ? 1
(A) Peak performance
(B) Integration with other schools
(C) Career opportunities
(D) Health and recreation
3. Name any two postural deformities of the spine. 2
4. Explain Newton's first law of motion. 3
OR
Explain Newton's third law of motion with a sports example. 3
5. Describe the benefits of Kapalbhati pranayama in detail. 5
`,
      },
    ];

    const res = extractQuestionsFromOfficialPdfPages({
      pages,
      paperId: "official-test-pe-2025",
      subjectId: "physical_education",
      year: 2025,
      academicYear: "2024-25",
      examType: "main_board",
      collectionType: "board_pyq",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025/XII/75_Physical%20Education.pdf",
      paperSetFallback: "Single PDF",
      chapterIdFallback: "physical_education-official-pyq",
      chapterTitleFallback: "Official CBSE Paper",
      verifiedAtIso: "2026-12-20T00:00:00.000Z",
    });

    expect(res.status).toBe("completed");
    expect(res.metadata).toEqual({
      paperCode: "75",
      paperSet: "Set-4",
      paperSeries: "ABC/1",
      totalMarks: 70,
      durationMinutes: 180,
    });
    expect(res.questions).toHaveLength(5);

    const q1 = res.questions[0];
    expect(q1.prompt).toBe(
      "Which one of the following is a post-competition responsibility of the technical committee ?"
    );
    expect(q1.marks).toBe(1);
    expect(q1.options).toHaveLength(4);
    expect(q1.sourcePageNumber).toBe(3);
    expect(q1.questionNumber).toBe("1");
    expect(q1.sectionTag).toBe("Section A");
    expect(q1.correctAnswerText).toBe(""); // Never fabricated
    expect(q1.explanation).toBe("");
    expect(q1.markingScheme).toEqual([]);

    const q4 = res.questions[3];
    expect(q4.hasInternalChoice).toBe(true);
    expect(q4.internalChoiceText).toContain("Newton's third law");
    expect(q4.marks).toBe(3);

    // Scanned / image-only PDF must NEVER be marked completed or verified
    const scanned = extractQuestionsFromOfficialPdfPages({
      pages: [{ pageNumber: 1, text: "" }, { pageNumber: 2, text: "   " }],
      paperId: "official-scanned-cs-2025",
      subjectId: "computer_science",
      year: 2025,
      academicYear: "2024-25",
      examType: "main_board",
      collectionType: "board_pyq",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025/XII/91_COMPUTER_SCIENCE.pdf",
      paperSetFallback: "Single PDF",
      chapterIdFallback: "computer_science-official-pyq",
      chapterTitleFallback: "Official CBSE Paper",
      verifiedAtIso: "2026-12-20T00:00:00.000Z",
    });
    expect(scanned.status).toBe("requires_review");
    expect(scanned.questions).toHaveLength(0);
  });

  it("blocks non-CBSE URLs during server probe and PDF extraction without marking verified", async () => {
    const blockedProbe = await probeOfficialDocument(
      "https://evil-mirror.example.com/physics.pdf"
    );
    expect(blockedProbe.accessible).toBe(false);
    expect(blockedProbe.errorMessage).toMatch(/non-CBSE/i);

    const fakePaper: PyqPaperRecord = {
      id: "official-test-blocked",
      subjectId: "physics",
      year: 2025,
      academicYear: "2024-25",
      paperSet: "Single PDF",
      title: "Blocked URL test",
      sourceUrl: "https://evil-mirror.example.com/physics.pdf",
      sourceNote: "Test",
      verificationStatus: "unverified",
      managedBy: "official_cbse_sync",
      documentFormat: "pdf",
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    };

    const extracted = await extractSingleOfficialPdf(fakePaper);
    expect(extracted.paper.ingestionStatus).toBe("unavailable_or_failed");
    expect(extracted.paper.verificationStatus).toBe("unverified");
    expect(extracted.questions).toHaveLength(0);
  });

  it("syncs idempotently into Dexie v8, preserves user records & bookmarks, keeps SQPs separate from board practice, and round-trips backup/reset", async () => {
    const testDb = await createInitializedTestDb();
    const restoreDb = await createInitializedTestDb();
    createdDbs.push(testDb, restoreDb);

    // User creates a personal paper first
    const userPaper = await createPyqPaper(
      {
        subjectId: "physics",
        year: 2024,
        academicYear: "2023-24",
        paperSet: "Set-1",
        title: "My Personal Physics Notes Paper",
      },
      testDb
    );

    const boardPaper: PyqPaperRecord = {
      id: "official-cbse-main-physical_education-2025-test",
      subjectId: "physical_education",
      year: 2025,
      academicYear: "2024-25",
      paperSet: "Set-4",
      paperCode: "75",
      title: "CBSE Class XII Physical Education 2025 — Main Board",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025/XII/75_Physical%20Education.pdf",
      sourceNote: "Official CBSE",
      verificationStatus: "official_verified",
      verifiedAt: "2026-12-20T00:00:00.000Z",
      examType: "main_board",
      collectionType: "board_pyq",
      documentFormat: "pdf",
      fingerprint: "abc123",
      ingestionStatus: "text_extraction_completed",
      extractedQuestionCount: 1,
      managedBy: "official_cbse_sync",
      isAvailable: true,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    };

    const sqpPaper: PyqPaperRecord = {
      ...boardPaper,
      id: "official-cbse-sqp-physical_education-2026-test",
      year: 2026,
      academicYear: "2025-26",
      collectionType: "sample_paper",
      title: "CBSE Class XII Physical Education 2025-26 — Official Sample Paper",
    };

    const boardQ = {
      id: "official-cbse-main-physical_education-2025-test-q1",
      subjectId: "physical_education" as const,
      chapterId: "physical_education-official-pyq",
      chapterTitle: "Official CBSE Paper",
      topic: "Section A · Q1",
      category: "MCQ" as const,
      difficulty: "Board Level" as const,
      marks: 1,
      prompt: "Board question prompt?",
      options: ["A", "B", "C", "D"],
      correctAnswerText: "",
      markingScheme: [],
      explanation: "",
      conceptTags: ["Official PYQ"],
      sourceType: "verified_pyq" as const,
      sourceNote: "Page 3",
      pyqPaperId: boardPaper.id,
      pyqYear: 2025,
      verificationStatus: "official_verified" as const,
      examType: "main_board" as const,
      collectionType: "board_pyq" as const,
      managedBy: "official_cbse_sync" as const,
      bookmarked: false,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    };

    const sqpQ = {
      ...boardQ,
      id: "official-cbse-sqp-physical_education-2026-test-q1",
      pyqPaperId: sqpPaper.id,
      pyqYear: 2026,
      collectionType: "sample_paper" as const,
    };

    const { inventory, summary } = buildCatalogueInventoryAndSummary(
      [boardPaper, sqpPaper],
      [boardQ, sqpQ]
    );

    const catalogue: OfficialPyqCatalogue = {
      schema: "study-arc-cbse-pyq-catalogue",
      version: 1,
      generatedAt: "2026-12-20T00:00:00.000Z",
      lastSuccessfulSyncAt: "2026-12-20T00:00:00.000Z",
      generator: "cli_seed",
      portalUrls: {
        questionPapers: "https://www.cbse.gov.in/cbsenew/question-paper.html",
        markingSchemes: "https://www.cbse.gov.in/cbsenew/marking-scheme.html",
        academicSamplePapers: [],
      },
      targetYears: [2022, 2023, 2024, 2025, 2026],
      targetSubjects: ["physics", "chemistry", "mathematics", "computer_science", "english", "physical_education"],
      papers: [boardPaper, sqpPaper],
      extractedQuestions: [boardQ, sqpQ],
      inventory,
      summary,
      failures: [],
    };

    // First sync adds both papers + questions without touching user paper
    const first = await syncOfficialPyqCatalogueToDb(catalogue, testDb);
    expect(first.papersAdded).toBe(2);
    expect(first.questionsAdded).toBe(2);
    expect((await testDb.pyqPapers.get(userPaper.id))?.title).toBe(
      "My Personal Physics Notes Paper"
    );

    // Bookmark the official board question
    const storedQ = await testDb.questions.get(boardQ.id);
    await testDb.questions.put({ ...storedQ!, bookmarked: true });

    // Second sync is completely idempotent (0 redundant writes)
    const second = await syncOfficialPyqCatalogueToDb(catalogue, testDb);
    expect(second.papersAdded).toBe(0);
    expect(second.papersUpdated).toBe(0);
    expect(second.questionsAdded).toBe(0);
    expect(second.questionsUpdated).toBe(0);

    // Updated content preserves user's bookmark
    const updatedCatalogue: OfficialPyqCatalogue = {
      ...catalogue,
      extractedQuestions: [{ ...boardQ, prompt: "Board question prompt (revised)?" }, sqpQ],
    };
    const third = await syncOfficialPyqCatalogueToDb(updatedCatalogue, testDb);
    expect(third.questionsUpdated).toBe(1);
    expect((await testDb.questions.get(boardQ.id))?.bookmarked).toBe(true);

    // Practice selection strictly excludes sample_paper (SQPs)
    const practiceSelection = buildPyqPracticeSelection(
      await testDb.questions.toArray(),
      await testDb.pyqPapers.toArray(),
      { subjectId: "physical_education" },
      10
    );
    expect(practiceSelection.map((q) => q.id)).toEqual([boardQ.id]);

    // v8 backup round-trip and reset compatibility
    const exported = await exportBackupData(loadPreferences(), testDb);
    await importBackupData(exported, restoreDb);
    expect(await restoreDb.pyqPapers.get(boardPaper.id)).toBeDefined();
    expect(await restoreDb.pyqPapers.get(userPaper.id)).toBeDefined();

    await resetDatabaseToCleanPlaceholders(restoreDb);
    expect(await restoreDb.pyqPapers.count()).toBe(0);
  });

  it("validates the preloaded public/pyq/cbse-pyq-catalogue.json integrity", () => {
    const cataloguePath = path.resolve(
      process.cwd(),
      "public/pyq/cbse-pyq-catalogue.json"
    );
    const raw = fs.readFileSync(cataloguePath, "utf8");
    const cat = JSON.parse(raw) as OfficialPyqCatalogue;

    expect(cat.schema).toBe("study-arc-cbse-pyq-catalogue");
    expect(cat.summary.mainBoardPapers).toBe(30);
    expect(cat.summary.compartmentPapers).toBe(30);
    expect(cat.summary.missingMainSlots).toEqual([]);
    expect(cat.summary.missingCompartmentSlots).toEqual([]);
    expect(cat.papers.every((p) => p.sourceUrl && isAuthoritativeCbseUrl(p.sourceUrl))).toBe(true);
    expect(
      cat.extractedQuestions.every(
        (q) => q.sourceType === "verified_pyq" && q.verificationStatus === "official_verified"
      )
    ).toBe(true);
  });
});
