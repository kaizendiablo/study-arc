import fs from "node:fs/promises";
import path from "node:path";
import type { OfficialPyqCatalogue, PyqPaperRecord, QuestionRecord } from "../src/types";
import {
  buildCatalogueInventoryAndSummary,
  extractSingleOfficialPdf,
  extractSingleOfficialZip,
} from "../src/pyq/officialPyqSync.ts";

const CATALOGUE_PATH = path.resolve(process.cwd(), "public/pyq/cbse-pyq-catalogue.json");
const CONCURRENCY = 4;

async function runPool<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, idx: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => next())
  );
  return results;
}

async function main() {
  const raw = await fs.readFile(CATALOGUE_PATH, "utf8");
  const catalogue = JSON.parse(raw) as OfficialPyqCatalogue;

  const boardPapers = catalogue.papers.filter(
    (p) => (p.collectionType ?? "board_pyq") === "board_pyq"
  );
  const sqpPapers = catalogue.papers.filter((p) => p.collectionType === "sample_paper");
  const existingQuestionsByPaper = new Map<string, QuestionRecord[]>();
  for (const q of catalogue.extractedQuestions) {
    if (!q.pyqPaperId) continue;
    const arr = existingQuestionsByPaper.get(q.pyqPaperId) ?? [];
    arr.push(q);
    existingQuestionsByPaper.set(q.pyqPaperId, arr);
  }

  console.log(
    `Starting P5.7.3 extraction for ${boardPapers.length} official board papers (keeping ${sqpPapers.length} SQPs untouched)...`
  );

  const reportRows: Array<{
    year: number;
    type: string;
    subject: string;
    format: string;
    sizeKB: number;
    pdfs: number;
    setsExtracted: number;
    questions: number;
    status: string;
    scanned: boolean;
    verification: string;
    error?: string;
  }> = [];

  const updatedBoardResults = await runPool(
    boardPapers,
    CONCURRENCY,
    async (paper): Promise<{ paper: PyqPaperRecord; questions: QuestionRecord[] }> => {
      const isZip =
        paper.documentFormat === "zip" ||
        (paper.sourceUrl ?? "").toLowerCase().endsWith(".zip");
      const label = `${paper.year} ${paper.examType === "compartment" ? "COMPTT" : "MAIN"} ${paper.subjectId}`;

      if (isZip) {
        const res = await extractSingleOfficialZip(paper, {
          force: true,
          maxArchiveBytes: 85 * 1024 * 1024,
        });
        const prevQs = existingQuestionsByPaper.get(paper.id) ?? [];
        const finalQs = res.questions.length > 0 ? res.questions : prevQs;
        const sizeKB = Math.round((res.paper.contentLengthBytes ?? 0) / 1024);
        reportRows.push({
          year: paper.year,
          type: paper.examType === "compartment" ? "COMPTT" : "MAIN",
          subject: paper.subjectId,
          format: "ZIP",
          sizeKB,
          pdfs: res.paper.discoveredPdfCount ?? 0,
          setsExtracted: res.paper.extractedSetCount ?? 0,
          questions: finalQs.length,
          status: res.paper.ingestionStatus ?? "unknown",
          scanned: Boolean(res.paper.isScannedDocument),
          verification: res.paper.verificationStatus,
          error: res.error,
        });
        console.log(
          `[ZIP] ${label.padEnd(32)} | PDFs:${String(res.paper.discoveredPdfCount ?? 0).padStart(2)} | Sets:${String(res.paper.extractedSetCount ?? 0).padStart(2)} | Qs:${String(finalQs.length).padStart(3)} | ${res.paper.ingestionStatus}`
        );
        return { paper: res.paper, questions: finalQs };
      }

      const res = await extractSingleOfficialPdf(paper, { force: true });
      const prevQs = existingQuestionsByPaper.get(paper.id) ?? [];
      const finalQs = res.questions.length > 0 ? res.questions : prevQs;
      const sizeKB = Math.round((res.paper.contentLengthBytes ?? 0) / 1024);
      reportRows.push({
        year: paper.year,
        type: paper.examType === "compartment" ? "COMPTT" : "MAIN",
        subject: paper.subjectId,
        format: "PDF",
        sizeKB,
        pdfs: res.paper.discoveredPdfCount ?? 1,
        setsExtracted: res.paper.extractedSetCount ?? (finalQs.length > 0 ? 1 : 0),
        questions: finalQs.length,
        status: res.paper.ingestionStatus ?? "unknown",
        scanned: Boolean(res.paper.isScannedDocument),
        verification: res.paper.verificationStatus,
        error: res.error,
      });
      console.log(
        `[PDF] ${label.padEnd(32)} | PDFs: 1 | Sets:${String(res.paper.extractedSetCount ?? 0).padStart(2)} | Qs:${String(finalQs.length).padStart(3)} | ${res.paper.ingestionStatus}`
      );
      return { paper: res.paper, questions: finalQs };
    }
  );

  // Merge back with untouched SQPs and their questions
  const nextPapers: PyqPaperRecord[] = [
    ...updatedBoardResults.map((r) => r.paper),
    ...sqpPapers,
  ].sort((a, b) => {
    const aCol = a.collectionType ?? "board_pyq";
    const bCol = b.collectionType ?? "board_pyq";
    if (aCol !== bCol) return aCol === "board_pyq" ? -1 : 1;
    if (a.year !== b.year) return b.year - a.year;
    const aEx = a.examType ?? "main_board";
    const bEx = b.examType ?? "main_board";
    if (aEx !== bEx) return aEx === "main_board" ? -1 : 1;
    return a.subjectId.localeCompare(b.subjectId);
  });

  const sqpIds = new Set(sqpPapers.map((p) => p.id));
  const sqpQuestions = catalogue.extractedQuestions.filter(
    (q) => q.pyqPaperId && sqpIds.has(q.pyqPaperId)
  );
  const boardQuestions = updatedBoardResults.flatMap((r) => r.questions);
  const nextQuestions = [...boardQuestions, ...sqpQuestions];

  const { inventory, summary } = buildCatalogueInventoryAndSummary(
    nextPapers,
    nextQuestions,
    catalogue.targetSubjects,
    catalogue.targetYears
  );

  const nextCatalogue: OfficialPyqCatalogue = {
    ...catalogue,
    generatedAt: new Date().toISOString(),
    papers: nextPapers,
    extractedQuestions: nextQuestions,
    inventory,
    summary,
  };

  const tmpPath = `${CATALOGUE_PATH}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(nextCatalogue, null, 2)}\n`, "utf8");
  await fs.rename(tmpPath, CATALOGUE_PATH);

  const completedPapers = reportRows.filter((r) => r.status === "text_extraction_completed");
  const scannedPapers = reportRows.filter((r) => r.scanned);
  const reviewPapers = reportRows.filter((r) => r.status === "text_requires_review");

  console.log("\n=== P5.7.3 EXTRACTION SUMMARY ===");
  console.log(`Board papers processed: ${reportRows.length}`);
  console.log(`Completed (verbatim extracted): ${completedPapers.length}`);
  console.log(`Requires review / OCR: ${reviewPapers.length} (scanned: ${scannedPapers.length})`);
  console.log(`Board PYQ questions extracted: ${boardQuestions.length}`);
  console.log(`SQP questions preserved separately: ${sqpQuestions.length}`);
  console.log(`Total catalogue questions: ${nextQuestions.length}`);

  const stat = await fs.stat(CATALOGUE_PATH);
  console.log(`Catalogue JSON size: ${(stat.size / 1024).toFixed(1)} KB`);
}

main().catch((err) => {
  console.error("Extraction failed:", err);
  process.exit(1);
});
