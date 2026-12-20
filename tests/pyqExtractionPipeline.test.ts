import zlib from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  createPyqPaper,
  createPyqQuestion,
  exportBackupData,
  importBackupData,
  logStudySession,
  syncOfficialPyqCatalogueToDb,
} from "../src/db/studyArcDb";
import {
  extractSafePdfsFromZipBuffer,
  inferHintsFromPdfEntryName,
  validateZipEntryPath,
} from "../src/pyq/officialZipExtractor";
import { extractQuestionsFromOfficialPdfPages } from "../src/pyq/officialPdfQuestionParser";
import { buildCatalogueInventoryAndSummary } from "../src/pyq/officialPyqSync";
import {
  buildPyqPracticeSelection,
  filterPyqQuestions,
} from "../src/pyq/pyqRepository";
import { loadPreferences } from "../src/utils/gamification";
import type { OfficialPyqCatalogue, PyqPaperRecord } from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

interface SyntheticZipEntry {
  name: string;
  data: Buffer;
  method?: 0 | 8;
  versionMadeBy?: number;
  externalFileAttrs?: number;
}

/**
 * Builds a valid standard 32-bit ZIP buffer in memory for deterministic security & multi-set tests.
 */
function buildSyntheticZip(entries: SyntheticZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const method = entry.method ?? 8;
    const compressed =
      method === 8 ? zlib.deflateRawSync(entry.data) : Buffer.from(entry.data);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(0, 14); // CRC not required by our parser
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(entry.data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    localParts.push(lfh, nameBuf, compressed);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(entry.versionMadeBy ?? 20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(0, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(entry.data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(entry.externalFileAttrs ?? 0, 38);
    cdh.writeUInt32LE(offset, 42);

    cdParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const cdBuffer = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuffer, eocd]);
}

describe("P5.7.3 — Official PYQ Question Extraction Pipeline", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("validates ZIP paths, blocks traversal/symlinks/unexpected types/fake PDFs, normalizes Windows CBSE paths, and deduplicates multi-set PDFs", () => {
    expect(validateZipEntryPath("../evil.pdf").safe).toBe(false);
    expect(validateZipEntryPath("sub\\..\\..\\evil.pdf").safe).toBe(false);
    expect(validateZipEntryPath("/etc/passwd.pdf").safe).toBe(false);
    expect(validateZipEntryPath("C:\\Windows\\evil.pdf").safe).toBe(false);
    expect(validateZipEntryPath("bad\0name.pdf").safe).toBe(false);
    expect(validateZipEntryPath("PHYSICS\\55-7-1.pdf")).toEqual({
      safe: true,
      normalized: "PHYSICS/55-7-1.pdf",
    });

    expect(inferHintsFromPdfEntryName("English_Core/1-S-2_English Core.pdf")).toEqual({
      paperCodeHint: "1/S/2",
      setHint: "Set-2",
    });
    expect(inferHintsFromPdfEntryName("PHYSICS\\55-7-3.pdf")).toEqual({
      paperCodeHint: "55/7/3",
      setHint: "Set-3",
    });

    const pdfSet1 = Buffer.from("%PDF-1.7 Set-1 content unique A");
    const pdfSet2 = Buffer.from("%PDF-1.7 Set-2 content unique B");
    const pdfSet1Dup = Buffer.from("%PDF-1.7 Set-1 content unique A");

    const zip = buildSyntheticZip([
      { name: "PHYSICS\\55-7-1.pdf", data: pdfSet1 },
      { name: "PHYSICS\\55-7-2.pdf", data: pdfSet2 },
      { name: "PHYSICS\\55-7-1-copy.pdf", data: pdfSet1Dup },
      { name: "PHYSICS\\55(B)-7_Physics.pdf", data: Buffer.from("%PDF-1.7 blind alt") },
      { name: "PHYSICS/225_Physics_Punjabi_Version.pdf", data: Buffer.from("%PDF-1.7 regional") },
      { name: "PHYSICS/55_Marking_Scheme.pdf", data: Buffer.from("%PDF-1.7 ms") },
      { name: "__MACOSX/._55-7-1.pdf", data: Buffer.from("junk") },
      { name: "../traversal.pdf", data: Buffer.from("%PDF-1.7 bad") },
      { name: "payload.exe", data: Buffer.from("MZ...") },
      { name: "fake.pdf", data: Buffer.from("<html>not a pdf</html>") },
      {
        name: "symlink.pdf",
        data: Buffer.from("%PDF-1.7 sym"),
        versionMadeBy: (3 << 8) | 20, // Unix
        externalFileAttrs: (0o120777 << 16) >>> 0, // S_IFLNK
      },
    ]);

    const res = extractSafePdfsFromZipBuffer(zip);
    expect(res.pdfs.map((p) => p.entryName)).toEqual([
      "PHYSICS/55-7-1.pdf",
      "PHYSICS/55-7-2.pdf",
    ]);
    expect(res.duplicateEntries).toHaveLength(1);
    expect(res.duplicateEntries[0].entryName).toBe("PHYSICS/55-7-1-copy.pdf");
    expect(res.skippedEntries.length).toBeGreaterThanOrEqual(4); // (B), Punjabi, MS, __MACOSX
    expect(res.rejectedEntries.map((r) => r.entryName)).toEqual(
      expect.arrayContaining(["../traversal.pdf", "payload.exe", "fake.pdf", "symlink.pdf"])
    );

    // Compression ratio bomb check
    const bombData = Buffer.alloc(200_000, "A");
    const bombZip = buildSyntheticZip([{ name: "bomb.pdf", data: bombData, method: 8 }]);
    const bombRes = extractSafePdfsFromZipBuffer(bombZip, { maxCompressionRatio: 5 });
    expect(bombRes.pdfs).toHaveLength(0);
    expect(bombRes.rejectedEntries[0].reason).toMatch(/compression ratio/i);
  });

  it("extracts SET~4 / header Q.P. codes / subpart marks / provenance metadata and flags scanned PDFs honestly", () => {
    const res = extractQuestionsFromOfficialPdfPages({
      pages: [
        {
          pageNumber: 1,
          text: `75/S Page 1 of 19
Series : WXYZ/S SET ~ 4
Maximum Marks : 70
Time allowed : 3 hours`,
        },
        {
          pageNumber: 3,
          text: `General Instructions :
SECTION – A
1. Which nutrient provides instant energy during exercise ? 1
(A) Fats
(B) Carbohydrates
(C) Proteins
(D) Vitamins
2. Name the two types of coordination in sports. 2
3. Differentiate between isotonic and isometric exercises. 3
4. (a) Define Newton's first law of motion. 1
(b) State its application in shot put. 2
5. Explain any five benefits of Suryanamaskar in daily life. 5
OR
Explain the procedure and contraindications of Vajrasana. 5`,
        },
      ],
      paperId: "official-pe-2025-comptt",
      subjectId: "physical_education",
      year: 2025,
      academicYear: "2024-25",
      examType: "compartment",
      collectionType: "board_pyq",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025-COMPTT/XII/Physical_Education.zip",
      sourceArchiveUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025-COMPTT/XII/Physical_Education.zip",
      sourceDocumentName: "Physical_Education.pdf",
      documentFingerprint: "deadbeef1234",
      extractionMethod: "pdf_text_from_zip",
      paperSetFallback: "All Sets (ZIP)",
      chapterIdFallback: "physical_education-official-pyq",
      chapterTitleFallback: "Official CBSE Paper (Chapter Review Pending)",
      verifiedAtIso: "2026-12-20T00:00:00.000Z",
    });

    expect(res.status).toBe("completed");
    expect(res.isScannedDocument).toBe(false);
    expect(res.extractionConfidence).toBe("high");
    expect(res.metadata.paperCode).toBe("75/S");
    expect(res.metadata.paperSet).toBe("Set-4");
    expect(res.metadata.totalMarks).toBe(70);
    expect(res.metadata.durationMinutes).toBe(180);
    expect(res.questions).toHaveLength(5);

    const q4 = res.questions.find((q) => q.questionNumber === "4")!;
    expect(q4.marks).toBe(3); // 1 + 2 explicit subpart marks
    expect(q4.extractionMethod).toBe("pdf_text_from_zip");
    expect(q4.extractionConfidence).toBe("high");
    expect(q4.reviewStatus).toBe("officially_verified");
    expect(q4.chapterMappingStatus).toBe("unmapped_pending_review");
    expect(q4.sourceDocumentName).toBe("Physical_Education.pdf");
    expect(q4.sourceArchiveUrl).toContain("Physical_Education.zip");
    expect(q4.documentFingerprint).toBe("deadbeef1234");
    expect(q4.correctAnswerText).toBe("");
    expect(q4.explanation).toBe("");
    expect(q4.markingScheme).toEqual([]);

    const q5 = res.questions.find((q) => q.questionNumber === "5")!;
    expect(q5.hasInternalChoice).toBe(true);
    expect(q5.internalChoiceText).toContain("Vajrasana");

    // Scanned PDF must NEVER be promoted to official_verified
    const scanned = extractQuestionsFromOfficialPdfPages({
      pages: [{ pageNumber: 1, text: "" }, { pageNumber: 2, text: "   " }],
      paperId: "official-cs-2024-main",
      subjectId: "computer_science",
      year: 2024,
      academicYear: "2023-24",
      examType: "main_board",
      collectionType: "board_pyq",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2024/XII/Computer_Science.zip",
      paperSetFallback: "All Sets (ZIP)",
      chapterIdFallback: "computer_science-official-pyq",
      chapterTitleFallback: "Official CBSE Paper",
      verifiedAtIso: "2026-12-20T00:00:00.000Z",
    });
    expect(scanned.status).toBe("requires_review");
    expect(scanned.isScannedDocument).toBe(true);
    expect(scanned.extractionConfidence).toBe("low");
    expect(scanned.reviewStatus).toBe("official_document_retrieved");
    expect(scanned.questions).toHaveLength(0);
  });

  it("supports unmapped chapter browsing, idempotent sync, user-data preservation, practice compatibility, and v8 backup round-trip", async () => {
    const db = await createInitializedTestDb();
    const restoreDb = await createInitializedTestDb();
    createdDbs.push(db, restoreDb);

    // Seed user-created paper, user question, and XP session
    const userPaper = await createPyqPaper(
      {
        subjectId: "physics",
        year: 2024,
        academicYear: "2023-24",
        paperSet: "Set-1",
        title: "Personal Physics Notes Paper",
      },
      db
    );
    const ch = (await db.chapters.toArray())[0];
    const userQ = await createPyqQuestion(
      {
        pyqPaperId: userPaper.id,
        subjectId: ch.subjectId,
        chapterId: ch.id,
        chapterTitle: ch.title,
        topic: "User Note",
        category: "Short Answer",
        difficulty: "Board Level",
        marks: 2,
        prompt: "My custom practice question?",
        correctAnswerText: "Custom answer",
      },
      db
    );
    await logStudySession(
      {
        subjectId: ch.subjectId,
        chapterId: ch.id,
        chapterTitle: ch.title,
        minutes: 25,
        notes: "XP guard",
      },
      undefined,
      db
    );
    const xpBefore = (await db.xpTransactions.toArray()).reduce(
      (s, tx) => s + tx.amount,
      0
    );

    const officialPaper: PyqPaperRecord = {
      id: "official-cbse-comptt-english-2025",
      subjectId: "english",
      year: 2025,
      academicYear: "2024-25",
      paperSet: "All Sets (3 PDFs)",
      title: "CBSE Class XII English Core 2025 — Compartment",
      sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper/2025-COMPTT/XII/English_Core.zip",
      sourceNote: "Official ZIP",
      verificationStatus: "official_verified",
      verifiedAt: "2026-12-20T00:00:00.000Z",
      examType: "compartment",
      collectionType: "board_pyq",
      documentFormat: "zip",
      discoveredPdfCount: 3,
      extractedSetCount: 2,
      extractedQuestionCount: 2,
      extractionMethod: "mixed_sets",
      extractionConfidence: "high",
      reviewStatus: "officially_verified",
      ingestionStatus: "text_extraction_completed",
      isScannedDocument: false,
      managedBy: "official_cbse_sync",
      isAvailable: true,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    };

    const set1Q = {
      id: "official-cbse-comptt-english-2025-1-s-1-q1",
      subjectId: "english" as const,
      chapterId: "english-official-pyq",
      chapterTitle: "Official CBSE Paper (Chapter Review Pending)",
      topic: "Section A · Q1",
      category: "Long Answer" as const,
      difficulty: "Board Level" as const,
      marks: 12,
      prompt: "Read the following passage carefully (Set-1).",
      correctAnswerText: "",
      markingScheme: [],
      explanation: "",
      conceptTags: ["Official PYQ", "2025"],
      sourceType: "verified_pyq" as const,
      sourceNote: "Extracted verbatim",
      pyqPaperId: officialPaper.id,
      pyqYear: 2025,
      pyqSetLabel: "Set-1",
      pyqPaperCode: "1/S/1",
      verificationStatus: "official_verified" as const,
      sourceUrl: officialPaper.sourceUrl,
      sourceArchiveUrl: officialPaper.sourceUrl,
      sourceDocumentName: "English_Core/1-S-1_English Core.pdf",
      documentFingerprint: "fp-set-1",
      extractionMethod: "pdf_text_from_zip" as const,
      extractionConfidence: "high" as const,
      reviewStatus: "officially_verified" as const,
      chapterMappingStatus: "unmapped_pending_review" as const,
      examType: "compartment" as const,
      collectionType: "board_pyq" as const,
      managedBy: "official_cbse_sync" as const,
      bookmarked: false,
      createdAt: "2026-12-20T00:00:00.000Z",
      updatedAt: "2026-12-20T00:00:00.000Z",
    };

    const set2Q = {
      ...set1Q,
      id: "official-cbse-comptt-english-2025-1-s-2-q1",
      prompt: "Read the following passage carefully (Set-2).",
      pyqSetLabel: "Set-2",
      pyqPaperCode: "1/S/2",
      sourceDocumentName: "English_Core/1-S-2_English Core.pdf",
      documentFingerprint: "fp-set-2",
    };

    const { inventory, summary } = buildCatalogueInventoryAndSummary(
      [officialPaper],
      [set1Q, set2Q]
    );
    const cat: OfficialPyqCatalogue = {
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
      targetYears: [2025],
      targetSubjects: ["english"],
      papers: [officialPaper],
      extractedQuestions: [set1Q, set2Q],
      inventory,
      summary,
      failures: [],
    };

    const first = await syncOfficialPyqCatalogueToDb(cat, db);
    expect(first.papersAdded).toBe(1);
    expect(first.questionsAdded).toBe(2);

    // Bookmark Set-1 Q1 and verify second sync is completely idempotent
    await db.questions.put({ ...set1Q, bookmarked: true });
    const second = await syncOfficialPyqCatalogueToDb(cat, db);
    expect(second.papersAdded).toBe(0);
    expect(second.papersUpdated).toBe(0);
    expect(second.questionsAdded).toBe(0);
    expect(second.questionsUpdated).toBe(0);
    expect((await db.questions.get(set1Q.id))?.bookmarked).toBe(true);

    // Unmapped chapter filter surfaces both official extracted questions
    const allPapers = await db.pyqPapers.toArray();
    const allQuestions = await db.questions.toArray();
    const unmapped = filterPyqQuestions(
      allQuestions,
      { subjectId: "english", chapterId: "unmapped" },
      allPapers
    );
    expect(unmapped.map((q) => q.id).sort()).toEqual([set1Q.id, set2Q.id].sort());

    // Practice selection works cleanly with extracted ZIP questions
    const practice = buildPyqPracticeSelection(
      allQuestions,
      allPapers,
      { subjectId: "english", year: 2025, paperSet: "Set-2" },
      10
    );
    expect(practice.map((q) => q.id)).toEqual([set2Q.id]);

    // User paper, user question, and XP preserved
    expect(await db.pyqPapers.get(userPaper.id)).toBeDefined();
    expect(await db.questions.get(userQ.id)).toBeDefined();
    const xpAfter = (await db.xpTransactions.toArray()).reduce(
      (s, tx) => s + tx.amount,
      0
    );
    expect(xpAfter).toBe(xpBefore);

    // v8 backup round-trip preserves P5.7.3 metadata intact
    const exported = await exportBackupData(loadPreferences(), db);
    await importBackupData(exported, restoreDb);
    const restoredQ = await restoreDb.questions.get(set1Q.id);
    expect(restoredQ?.sourceDocumentName).toBe("English_Core/1-S-1_English Core.pdf");
    expect(restoredQ?.extractionMethod).toBe("pdf_text_from_zip");
    expect(restoredQ?.documentFingerprint).toBe("fp-set-1");
  });
});
