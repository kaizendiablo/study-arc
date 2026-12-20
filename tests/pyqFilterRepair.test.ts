import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  createPyqPaper,
  logStudySession,
  syncOfficialPyqCatalogueToDb,
} from "../src/db/studyArcDb";
import {
  buildPyqOverviewStats,
  buildPyqPracticeSelection,
  extractPyqFilterOptions,
  filterPyqPapers,
  filterPyqQuestions,
  normalizeExamYear,
} from "../src/pyq/pyqRepository";
import { SUBJECTS } from "../src/data/curriculum";
import type { OfficialPyqCatalogue } from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

const SUBJECT_IDS = SUBJECTS.map((s) => s.id);

function loadRealOfficialCatalogue(): OfficialPyqCatalogue {
  const cataloguePath = path.resolve(
    process.cwd(),
    "public/pyq/cbse-pyq-catalogue.json"
  );
  return JSON.parse(fs.readFileSync(cataloguePath, "utf8")) as OfficialPyqCatalogue;
}

describe("P5.7.2 — Official PYQ Catalogue Visibility & Filter Repair", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("synchronizes the real official catalogue and filters all years 2022–2026 accurately", async () => {
    const db = await createInitializedTestDb();
    createdDbs.push(db);

    const seededQuestionsBefore = await db.questions.count();
    const catalogue = loadRealOfficialCatalogue();
    const expectedOfficialQs = catalogue.extractedQuestions.length;
    const syncResult = await syncOfficialPyqCatalogueToDb(catalogue, db);
    expect(syncResult.papersAdded).toBe(84);
    expect(syncResult.questionsAdded).toBe(expectedOfficialQs);

    const papers = await db.pyqPapers.toArray();
    const questions = await db.questions.toArray();
    expect(papers).toHaveLength(84);
    expect(questions).toHaveLength(seededQuestionsBefore + expectedOfficialQs);

    // 2022 has 12 board papers (6 Main Board + 6 Compartment) and 0 SQPs
    const year2022All = filterPyqPapers(papers, { year: 2022 });
    expect(year2022All).toHaveLength(12);
    expect(filterPyqPapers(papers, { year: 2022, collectionFilter: "main_board" })).toHaveLength(6);
    expect(filterPyqPapers(papers, { year: 2022, collectionFilter: "compartment" })).toHaveLength(6);
    expect(filterPyqPapers(papers, { year: 2022, collectionFilter: "sample_paper" })).toHaveLength(0);

    // 2023–2026 each have 18 papers (6 Main + 6 Compartment + 6 SQP)
    for (const yr of [2023, 2024, 2025, 2026]) {
      expect(filterPyqPapers(papers, { year: yr })).toHaveLength(18);
      expect(filterPyqPapers(papers, { year: yr, collectionFilter: "board_all" })).toHaveLength(12);
      expect(filterPyqPapers(papers, { year: yr, collectionFilter: "main_board" })).toHaveLength(6);
      expect(filterPyqPapers(papers, { year: yr, collectionFilter: "compartment" })).toHaveLength(6);
      expect(filterPyqPapers(papers, { year: yr, collectionFilter: "sample_paper" })).toHaveLength(6);
    }

    // Filter options include all 5 target years in descending order
    const options = extractPyqFilterOptions(questions, papers);
    expect(options.years).toEqual([2026, 2025, 2024, 2023, 2022]);
  });

  it("filters every target subject accurately across Main Board, Compartment, and Sample Papers", async () => {
    const db = await createInitializedTestDb();
    createdDbs.push(db);

    await syncOfficialPyqCatalogueToDb(loadRealOfficialCatalogue(), db);
    const papers = await db.pyqPapers.toArray();

    for (const subjectId of SUBJECT_IDS) {
      expect(filterPyqPapers(papers, { subjectId })).toHaveLength(14);
      expect(filterPyqPapers(papers, { subjectId, collectionFilter: "main_board" })).toHaveLength(5);
      expect(filterPyqPapers(papers, { subjectId, collectionFilter: "compartment" })).toHaveLength(5);
      expect(filterPyqPapers(papers, { subjectId, collectionFilter: "sample_paper" })).toHaveLength(4);
      expect(filterPyqPapers(papers, { subjectId, collectionFilter: "board_all" })).toHaveLength(10);
    }

    // Global collection separation
    expect(filterPyqPapers(papers, { collectionFilter: "main_board" })).toHaveLength(30);
    expect(filterPyqPapers(papers, { collectionFilter: "compartment" })).toHaveLength(30);
    expect(filterPyqPapers(papers, { collectionFilter: "board_all" })).toHaveLength(60);
    expect(filterPyqPapers(papers, { collectionFilter: "sample_paper" })).toHaveLength(24);
  });

  it("strictly separates Official Sample Papers (SQPs) from Board PYQ questions and overview KPIs", async () => {
    const db = await createInitializedTestDb();
    createdDbs.push(db);

    const catalogue = loadRealOfficialCatalogue();
    const expectedBoardQs = catalogue.extractedQuestions.filter(
      (q) => q.collectionType !== "sample_paper"
    ).length;
    const expectedSqpQs = catalogue.extractedQuestions.filter(
      (q) => q.collectionType === "sample_paper"
    ).length;
    await syncOfficialPyqCatalogueToDb(catalogue, db);
    const papers = await db.pyqPapers.toArray();
    const questions = await db.questions.toArray();

    const stats = buildPyqOverviewStats(questions, papers, [...SUBJECT_IDS]);
    expect(stats.totalPapers).toBe(84);
    expect(stats.boardPapersCount).toBe(60);
    expect(stats.mainBoardPapersCount).toBe(30);
    expect(stats.compartmentPapersCount).toBe(30);
    expect(stats.samplePapersCount).toBe(24);
    expect(stats.officialVerifiedPyqs).toBe(expectedBoardQs);
    expect(stats.samplePaperQuestionCount).toBe(expectedSqpQs);

    // "pyq_only" and "official_verified_pyq" exclude SQPs by default
    const pyqOnly = filterPyqQuestions(questions, { verificationFilter: "pyq_only" }, papers);
    expect(pyqOnly).toHaveLength(expectedBoardQs);
    expect(pyqOnly.every((q) => q.collectionType !== "sample_paper")).toBe(true);

    const officialBoardOnly = filterPyqQuestions(
      questions,
      { verificationFilter: "official_verified_pyq" },
      papers
    );
    expect(officialBoardOnly).toHaveLength(expectedBoardQs);
    expect(officialBoardOnly.every((q) => q.collectionType !== "sample_paper")).toBe(true);

    // Explicitly selecting sample_paper surfaces all SQP questions separately
    const sqpQuestions = filterPyqQuestions(
      questions,
      { collectionFilter: "sample_paper" },
      papers
    );
    expect(sqpQuestions).toHaveLength(expectedSqpQs);

    // Practice mode never pulls SQPs into board PYQ sessions
    const physicsPractice = buildPyqPracticeSelection(
      questions,
      papers,
      { subjectId: "physics", year: 2026 },
      25
    );
    expect(physicsPractice.every((q) => q.collectionType === "board_pyq")).toBe(true);

    const pePractice = buildPyqPracticeSelection(
      questions,
      papers,
      { subjectId: "physical_education", year: 2025 },
      50
    );
    expect(pePractice.length).toBeGreaterThanOrEqual(20);
    expect(pePractice.every((q) => q.collectionType === "board_pyq")).toBe(true);
  });

  it("handles combined filters, string/whitespace normalization, Reset Filters, and honest empty states", async () => {
    const db = await createInitializedTestDb();
    createdDbs.push(db);

    const seededQuestionsBefore = await db.questions.count();
    const catalogue = loadRealOfficialCatalogue();
    await syncOfficialPyqCatalogueToDb(catalogue, db);
    const papers = await db.pyqPapers.toArray();
    const questions = await db.questions.toArray();

    // Year normalization edge cases
    expect(normalizeExamYear(" 2022 ")).toBe(2022);
    expect(normalizeExamYear("CBSE 2024 Main")).toBe(2024);
    expect(normalizeExamYear(2025)).toBe(2025);
    expect(normalizeExamYear("invalid")).toBeUndefined();

    // Combined subject + string year + collection + whitespace/case-insensitive set
    const phys2022Paper = papers.find(
      (p) => p.subjectId === "physics" && p.year === 2022 && p.examType === "main_board"
    )!;
    const physics2022Main = filterPyqPapers(papers, {
      subjectId: "physics",
      year: " 2022 " as unknown as number,
      collectionFilter: "main_board",
      paperSet: `  ${phys2022Paper.paperSet.toUpperCase()}  `,
    });
    expect(physics2022Main).toHaveLength(1);
    expect(physics2022Main[0].subjectId).toBe("physics");
    expect(physics2022Main[0].year).toBe(2022);
    expect(physics2022Main[0].examType).toBe("main_board");

    // Empty / scanned results behave honestly
    expect(filterPyqPapers(papers, { year: 2020 })).toEqual([]);
    expect(
      filterPyqPapers(papers, {
        subjectId: "computer_science",
        year: 2022,
        collectionFilter: "main_board",
        verificationFilter: "official_verified",
      })
    ).toEqual([]);
    expect(
      filterPyqQuestions(
        questions,
        {
          subjectId: "computer_science",
          year: 2022,
          collectionFilter: "main_board",
          verificationFilter: "pyq_only",
        },
        papers
      )
    ).toEqual([]);

    // Reset Filters ("all" defaults) restores full dataset (existing user/seeded + official)
    expect(
      filterPyqPapers(papers, {
        subjectId: "all",
        year: "all",
        collectionFilter: "all",
        paperSet: "all",
        verificationFilter: "all",
        ingestionStatus: "all",
        searchQuery: "",
      })
    ).toHaveLength(84);
    expect(
      filterPyqQuestions(
        questions,
        {
          subjectId: "all",
          chapterId: "all",
          year: "all",
          collectionFilter: "all",
          paperSet: "all",
          marks: "all",
          difficulty: "all",
          category: "all",
          verificationFilter: "all",
          searchQuery: "",
        },
        papers
      )
    ).toHaveLength(seededQuestionsBefore + catalogue.extractedQuestions.length);
  });

  it("keeps refresh idempotent and preserves user-created papers, bookmarks, and XP untouched", async () => {
    const db = await createInitializedTestDb();
    createdDbs.push(db);

    const userPaper = await createPyqPaper(
      {
        subjectId: "chemistry",
        year: 2022,
        academicYear: "2021-22",
        paperSet: "Set-2",
        title: "My Personal 2022 Chemistry Paper",
      },
      db
    );
    const anyChapter = (await db.chapters.toArray())[0];
    await logStudySession(
      {
        subjectId: anyChapter.subjectId,
        chapterId: anyChapter.id,
        chapterTitle: anyChapter.title,
        minutes: 30,
        notes: "XP preservation check",
      },
      undefined,
      db
    );

    const xpBefore = (await db.xpTransactions.toArray()).reduce(
      (sum, tx) => sum + tx.amount,
      0
    );
    expect(xpBefore).toBeGreaterThan(0);

    const catalogue = loadRealOfficialCatalogue();
    const first = await syncOfficialPyqCatalogueToDb(catalogue, db);
    expect(first.papersAdded).toBe(84);

    // Bookmark one real extracted board question
    const sampleBoardQ = (await db.questions.toArray()).find(
      (q) => q.collectionType === "board_pyq"
    )!;
    await db.questions.put({ ...sampleBoardQ, bookmarked: true });

    // Second refresh is completely idempotent
    const second = await syncOfficialPyqCatalogueToDb(catalogue, db);
    expect(second.papersAdded).toBe(0);
    expect(second.papersUpdated).toBe(0);
    expect(second.questionsAdded).toBe(0);
    expect(second.questionsUpdated).toBe(0);

    // User paper filter finds only the user's paper
    const allPapers = await db.pyqPapers.toArray();
    const userOnly = filterPyqPapers(allPapers, { collectionFilter: "user_entered" });
    expect(userOnly.map((p) => p.id)).toEqual([userPaper.id]);

    // Bookmark and XP remain intact
    expect((await db.questions.get(sampleBoardQ.id))?.bookmarked).toBe(true);
    const xpAfter = (await db.xpTransactions.toArray()).reduce(
      (sum, tx) => sum + tx.amount,
      0
    );
    expect(xpAfter).toBe(xpBefore);
  });
});
