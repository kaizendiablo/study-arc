import crypto from "node:crypto";
import type {
  OfficialPyqCatalogue,
  OfficialPyqInventorySlot,
  PyqPaperRecord,
  QuestionRecord,
  SubjectId,
} from "../types";
import { isAuthoritativeCbseUrl } from "../curriculum/sourceRegistry.ts";
import { extractPdfPagesFromBuffer } from "../curriculum/pdfExtractor.ts";
import {
  CBSE_ACADEMIC_SQP_PORTALS,
  CBSE_MARKING_SCHEME_PORTAL_URL,
  CBSE_PYQ_PORTAL_URL,
  TARGET_PYQ_SUBJECTS,
  TARGET_PYQ_YEARS,
  TARGET_SUBJECT_LABELS,
  discoverAcademicSamplePaperLinksFromHtml,
  discoverOfficialMarkingSchemeLinksFromHtml,
  discoverOfficialPyqLinksFromHtml,
  type DiscoveredOfficialPaperLink,
} from "./officialCbseDiscovery.ts";
import { extractQuestionsFromOfficialPdfPages } from "./officialPdfQuestionParser.ts";
import { extractSafePdfsFromZipBuffer } from "./officialZipExtractor.ts";

const USER_AGENT = "Mozilla/5.0 (compatible; StudyArc-CBSE-PYQ/1.0)";
const MAX_DIRECT_PDF_BYTES = 20 * 1024 * 1024;
const MAX_OFFICIAL_ZIP_BYTES = 85 * 1024 * 1024;
const HEAD_TIMEOUT_MS = 12000;
const DOWNLOAD_TIMEOUT_MS = 45000;
const FETCH_CONCURRENCY = 6;

const FALLBACK_CHAPTER_ID_BY_SUBJECT: Record<SubjectId, { id: string; title: string }> = {
  physics: { id: "physics-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
  chemistry: { id: "chemistry-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
  mathematics: { id: "mathematics-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
  computer_science: { id: "computer_science-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
  english: { id: "english-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
  physical_education: { id: "physical_education-official-pyq", title: "Official CBSE Paper (Chapter Review Pending)" },
};

function sha256Hex(data: Buffer | Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Fetches an official CBSE URL only, rejecting redirects that leave official CBSE hosts.
 */
async function safeOfficialFetch(
  url: string,
  options: {
    method: "GET" | "HEAD";
    headers?: Record<string, string>;
    timeoutMs: number;
  }
): Promise<Response> {
  if (!isAuthoritativeCbseUrl(url)) {
    throw new Error(`Blocked non-CBSE URL: ${url}`);
  }

  let currentUrl = url;
  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        method: options.method,
        headers: {
          "User-Agent": USER_AGENT,
          Accept:
            options.method === "HEAD"
              ? "*/*"
              : "text/html,application/xhtml+xml,application/pdf,application/zip,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          ...(options.headers ?? {}),
        },
        redirect: "manual",
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return res;
        const nextUrl = new URL(loc, currentUrl).toString();
        if (!isAuthoritativeCbseUrl(nextUrl)) {
          throw new Error(`Blocked redirect to non-CBSE host: ${nextUrl}`);
        }
        currentUrl = nextUrl;
        continue;
      }

      if (res.url && !isAuthoritativeCbseUrl(res.url)) {
        throw new Error(`Blocked unexpected non-CBSE response host: ${res.url}`);
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects while contacting official CBSE portal.");
}

async function fetchOfficialHtml(url: string): Promise<string> {
  const res = await safeOfficialFetch(url, {
    method: "GET",
    timeoutMs: 20000,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  }
  return res.text();
}

export interface HeadCheckResult {
  accessible: boolean;
  notModified: boolean;
  status: number;
  etag?: string;
  lastModified?: string;
  contentLengthBytes?: number;
  contentType?: string;
  fingerprint?: string;
  errorMessage?: string;
}

export async function probeOfficialDocument(
  url: string,
  prev?: Pick<PyqPaperRecord, "etag" | "lastModified" | "contentLengthBytes" | "fingerprint">
): Promise<HeadCheckResult> {
  const headers: Record<string, string> = {};
  if (prev?.etag) headers["If-None-Match"] = prev.etag;
  if (prev?.lastModified) headers["If-Modified-Since"] = prev.lastModified;

  try {
    const res = await safeOfficialFetch(url, {
      method: "HEAD",
      headers,
      timeoutMs: HEAD_TIMEOUT_MS,
    });
    const etag = res.headers.get("etag") ?? prev?.etag;
    const lastModified = res.headers.get("last-modified") ?? prev?.lastModified;
    const rawLen = res.headers.get("content-length");
    const contentLengthBytes = rawLen && /^\d+$/.test(rawLen) ? Number(rawLen) : prev?.contentLengthBytes;
    const contentType = res.headers.get("content-type") ?? undefined;

    if (res.status === 304) {
      return {
        accessible: true,
        notModified: true,
        status: 304,
        etag,
        lastModified,
        contentLengthBytes,
        contentType,
        fingerprint:
          prev?.fingerprint ??
          sha256Hex(`${url}|${etag ?? ""}|${lastModified ?? ""}|${contentLengthBytes ?? ""}`),
      };
    }

    if (!res.ok) {
      return {
        accessible: false,
        notModified: false,
        status: res.status,
        etag,
        lastModified,
        contentLengthBytes,
        contentType,
        errorMessage: `HTTP ${res.status} ${res.statusText}`,
      };
    }

    const fingerprint = sha256Hex(
      `${url}|${etag ?? ""}|${lastModified ?? ""}|${contentLengthBytes ?? ""}`
    );
    return {
      accessible: true,
      notModified: Boolean(prev?.fingerprint && prev.fingerprint === fingerprint),
      status: res.status,
      etag,
      lastModified,
      contentLengthBytes,
      contentType,
      fingerprint,
    };
  } catch (err) {
    return {
      accessible: false,
      notModified: false,
      status: 0,
      errorMessage: err instanceof Error ? err.message : "Network error",
    };
  }
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx]);
    }
  }

  const pool = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () =>
    next()
  );
  await Promise.all(pool);
  return results;
}

export async function extractSingleOfficialZip(
  paper: PyqPaperRecord,
  options?: { force?: boolean; maxArchiveBytes?: number }
): Promise<{
  paper: PyqPaperRecord;
  questions: QuestionRecord[];
  downloaded: boolean;
  setSummaries: Array<{
    entryName: string;
    paperSet?: string;
    paperCode?: string;
    sha256: string;
    pageCount: number;
    status: "completed" | "requires_review";
    isScanned: boolean;
    questionCount: number;
  }>;
  error?: string;
}> {
  const now = new Date().toISOString();
  const maxBytes = options?.maxArchiveBytes ?? MAX_OFFICIAL_ZIP_BYTES;
  if (!paper.sourceUrl || !isAuthoritativeCbseUrl(paper.sourceUrl)) {
    return {
      paper: {
        ...paper,
        ingestionStatus: "unavailable_or_failed",
        verificationStatus: "unverified",
        isAvailable: false,
        extractionNote: "Official CBSE ZIP URL is missing or rejected by host policy.",
        updatedAt: now,
      },
      questions: [],
      downloaded: false,
      setSummaries: [],
      error: "Invalid or non-CBSE URL",
    };
  }

  const headers: Record<string, string> = {};
  if (!options?.force && paper.etag) headers["If-None-Match"] = paper.etag;
  if (!options?.force && paper.lastModified) headers["If-Modified-Since"] = paper.lastModified;

  try {
    const res = await safeOfficialFetch(paper.sourceUrl, {
      method: "GET",
      headers,
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
    });

    if (res.status === 304) {
      return { paper, questions: [], downloaded: false, setSummaries: [] };
    }
    if (!res.ok) {
      return {
        paper: {
          ...paper,
          ingestionStatus: "unavailable_or_failed",
          verificationStatus: "unverified",
          isAvailable: false,
          extractionNote: `Failed to download official ZIP archive (HTTP ${res.status} ${res.statusText}).`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
        setSummaries: [],
        error: `HTTP ${res.status}`,
      };
    }

    const rawLen = res.headers.get("content-length");
    const declaredBytes = rawLen && /^\d+$/.test(rawLen) ? Number(rawLen) : undefined;
    if (declaredBytes && declaredBytes > maxBytes) {
      return {
        paper: {
          ...paper,
          contentLengthBytes: declaredBytes,
          ingestionStatus: "text_requires_review",
          verificationStatus: "unverified",
          isAvailable: true,
          retrievedAt: now,
          extractionNote: `Official ZIP is ${(declaredBytes / (1024 * 1024)).toFixed(1)} MB (exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB automatic extraction cap). Download directly from official CBSE archive.`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
        setSummaries: [],
      };
    }

    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      return {
        paper: {
          ...paper,
          contentLengthBytes: ab.byteLength,
          ingestionStatus: "text_requires_review",
          verificationStatus: "unverified",
          isAvailable: true,
          retrievedAt: now,
          extractionNote: `Official ZIP exceeded ${(maxBytes / (1024 * 1024)).toFixed(0)} MB automatic extraction cap.`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
        setSummaries: [],
      };
    }

    const zipBuffer = Buffer.from(ab);
    const zipSha = sha256Hex(zipBuffer);
    const etag = res.headers.get("etag") ?? paper.etag;
    const lastModified = res.headers.get("last-modified") ?? paper.lastModified;

    const extractedZip = extractSafePdfsFromZipBuffer(zipBuffer);
    const fallbackCh = FALLBACK_CHAPTER_ID_BY_SUBJECT[paper.subjectId];
    const allQuestions: QuestionRecord[] = [];
    const seenQuestionFingerprints = new Set<string>();
    const setSummaries: Array<{
      entryName: string;
      paperSet?: string;
      paperCode?: string;
      sha256: string;
      pageCount: number;
      status: "completed" | "requires_review";
      isScanned: boolean;
      questionCount: number;
    }> = [];

    const skippedNotes = [
      ...extractedZip.skippedEntries.map((e) => `Skipped ${e.entryName}: ${e.reason}`),
      ...extractedZip.rejectedEntries.map((e) => `Rejected ${e.entryName}: ${e.reason}`),
      ...extractedZip.duplicateEntries.map(
        (e) => `Duplicate ${e.entryName} (identical to ${e.duplicateOf})`
      ),
    ];

    let totalPages = 0;
    let firstMetaCode: string | undefined;
    let firstMetaSet: string | undefined;
    let firstMetaSeries: string | undefined;
    let firstTotalMarks: number | undefined;
    let firstDurationMinutes: number | undefined;
    let completedSetCount = 0;
    let scannedSetCount = 0;

    for (const pdfEntry of extractedZip.pdfs) {
      let pages;
      try {
        pages = await extractPdfPagesFromBuffer(new Uint8Array(pdfEntry.data));
      } catch (err) {
        skippedNotes.push(
          `Failed reading PDF ${pdfEntry.entryName}: ${err instanceof Error ? err.message : "unknown error"}`
        );
        setSummaries.push({
          entryName: pdfEntry.entryName,
          paperSet: pdfEntry.setHint,
          paperCode: pdfEntry.paperCodeHint,
          sha256: pdfEntry.sha256,
          pageCount: 0,
          status: "requires_review",
          isScanned: false,
          questionCount: 0,
        });
        continue;
      }

      totalPages += pages.length;
      const setSlug =
        extractedZip.pdfs.length === 1
          ? ""
          : (pdfEntry.paperCodeHint ?? pdfEntry.setHint ?? `doc-${pdfEntry.sha256.slice(0, 8)}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-");
      const idPrefix = setSlug ? `${paper.id}-${setSlug}` : paper.id;

      const parsed = extractQuestionsFromOfficialPdfPages({
        pages,
        paperId: paper.id,
        idPrefix,
        subjectId: paper.subjectId,
        year: paper.year,
        academicYear: paper.academicYear,
        examType: paper.examType ?? "main_board",
        collectionType: paper.collectionType ?? "board_pyq",
        sourceUrl: paper.sourceUrl,
        sourceArchiveUrl: paper.sourceUrl,
        sourceDocumentName: pdfEntry.entryName,
        documentFingerprint: pdfEntry.sha256,
        extractionMethod: "pdf_text_from_zip",
        paperSetFallback: pdfEntry.setHint ?? paper.paperSet,
        paperCodeHint: pdfEntry.paperCodeHint ?? paper.paperCode,
        chapterIdFallback: fallbackCh.id,
        chapterTitleFallback: fallbackCh.title,
        verifiedAtIso: now,
      });

      if (!firstMetaCode && parsed.metadata.paperCode) firstMetaCode = parsed.metadata.paperCode;
      if (!firstMetaSet && (parsed.metadata.paperSet ?? pdfEntry.setHint)) {
        firstMetaSet = parsed.metadata.paperSet ?? pdfEntry.setHint;
      }
      if (!firstMetaSeries && parsed.metadata.paperSeries) {
        firstMetaSeries = parsed.metadata.paperSeries;
      }
      if (!firstTotalMarks && parsed.metadata.totalMarks) {
        firstTotalMarks = parsed.metadata.totalMarks;
      }
      if (!firstDurationMinutes && parsed.metadata.durationMinutes) {
        firstDurationMinutes = parsed.metadata.durationMinutes;
      }

      if (parsed.isScannedDocument) scannedSetCount += 1;
      if (parsed.status === "completed") completedSetCount += 1;

      let addedForSet = 0;
      for (const q of parsed.questions) {
        const dedupKey = `${pdfEntry.sha256}|${q.questionNumber}|${q.prompt.slice(0, 80).toLowerCase()}`;
        if (seenQuestionFingerprints.has(dedupKey)) continue;
        seenQuestionFingerprints.add(dedupKey);
        allQuestions.push(q);
        addedForSet += 1;
      }

      setSummaries.push({
        entryName: pdfEntry.entryName,
        paperSet: parsed.metadata.paperSet ?? pdfEntry.setHint,
        paperCode: parsed.metadata.paperCode ?? pdfEntry.paperCodeHint,
        sha256: pdfEntry.sha256,
        pageCount: pages.length,
        status: parsed.status,
        isScanned: parsed.isScannedDocument,
        questionCount: addedForSet,
      });
    }

    const discoveredCount = extractedZip.pdfs.length;
    const isCompleted = completedSetCount > 0 && allQuestions.length > 0;
    const allScanned = discoveredCount > 0 && scannedSetCount === discoveredCount;
    const hasMixedSets = completedSetCount > 0 && completedSetCount < discoveredCount;

    const noteParts: string[] = [];
    if (discoveredCount === 0) {
      noteParts.push("ZIP archive contained no valid English question-paper PDFs.");
    } else if (isCompleted) {
      noteParts.push(
        `Extracted ${allQuestions.length} verbatim question(s) from ${completedSetCount}/${discoveredCount} PDF set(s) inside official ZIP.`
      );
      if (hasMixedSets) {
        noteParts.push(
          `${discoveredCount - completedSetCount} set(s) required review or OCR and were left unindexed.`
        );
      }
    } else if (allScanned) {
      noteParts.push(
        `All ${discoveredCount} English PDF(s) inside official ZIP appear scanned/image-based (OCR unavailable in this environment). Original archive retained for download and manual review.`
      );
    } else {
      noteParts.push(
        `Inspected ${discoveredCount} PDF(s) inside official ZIP, but text segmentation did not meet verbatim confidence thresholds. Retained for manual review.`
      );
    }
    if (extractedZip.skippedEntries.length > 0) {
      noteParts.push(`${extractedZip.skippedEntries.length} non-target/regional/metadata file(s) skipped.`);
    }
    if (extractedZip.rejectedEntries.length > 0) {
      noteParts.push(`${extractedZip.rejectedEntries.length} unsafe/unexpected file(s) rejected.`);
    }

    const updatedPaper: PyqPaperRecord = {
      ...paper,
      paperCode: firstMetaCode ?? paper.paperCode,
      paperSet:
        discoveredCount > 1
          ? `All Sets (${discoveredCount} PDFs)`
          : firstMetaSet ?? paper.paperSet,
      paperSeries: firstMetaSeries ?? paper.paperSeries,
      totalMarks: firstTotalMarks ?? paper.totalMarks,
      durationMinutes: firstDurationMinutes ?? paper.durationMinutes,
      contentLengthBytes: zipBuffer.byteLength,
      etag,
      lastModified,
      fingerprint: zipSha,
      retrievedAt: now,
      pageCount: totalPages > 0 ? totalPages : paper.pageCount,
      discoveredPdfCount: discoveredCount,
      extractedSetCount: completedSetCount,
      extractedQuestionCount: allQuestions.length,
      skippedEntryNotes: skippedNotes.slice(0, 20),
      extractionMethod: hasMixedSets
        ? "mixed_sets"
        : isCompleted
          ? "pdf_text_from_zip"
          : "none_scanned_ocr_unavailable",
      extractionConfidence: isCompleted ? "high" : "low",
      isScannedDocument: allScanned,
      ingestionStatus: isCompleted
        ? "text_extraction_completed"
        : "text_requires_review",
      reviewStatus: isCompleted
        ? "officially_verified"
        : "official_document_retrieved",
      verificationStatus: isCompleted ? "official_verified" : "unverified",
      verifiedAt: isCompleted ? now : undefined,
      extractionNote: noteParts.join(" "),
      isAvailable: true,
      sourceNote: isCompleted
        ? `Official CBSE ZIP extracted safely (${allQuestions.length} verbatim Qs across ${completedSetCount} set(s)).`
        : "Official CBSE ZIP retrieved; download directly to inspect scanned or complex sets.",
      updatedAt: now,
    };

    return {
      paper: updatedPaper,
      questions: allQuestions,
      downloaded: true,
      setSummaries,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ZIP extraction error";
    return {
      paper: {
        ...paper,
        ingestionStatus: "text_requires_review",
        verificationStatus: "unverified",
        isAvailable: paper.isAvailable ?? false,
        extractionNote: `Automatic ZIP extraction failed: ${msg}`,
        updatedAt: now,
      },
      questions: [],
      downloaded: false,
      setSummaries: [],
      error: msg,
    };
  }
}

export async function extractSingleOfficialPdf(
  paper: PyqPaperRecord,
  options?: { force?: boolean; maxZipBytes?: number }
): Promise<{
  paper: PyqPaperRecord;
  questions: QuestionRecord[];
  downloaded: boolean;
  error?: string;
}> {
  const now = new Date().toISOString();
  if (!paper.sourceUrl || !isAuthoritativeCbseUrl(paper.sourceUrl)) {
    return {
      paper: {
        ...paper,
        ingestionStatus: "unavailable_or_failed",
        extractionNote: "Official CBSE PDF URL is missing or rejected by host policy.",
        isAvailable: false,
        updatedAt: now,
      },
      questions: [],
      downloaded: false,
      error: "Invalid or non-CBSE URL",
    };
  }

  if (paper.documentFormat === "zip" || paper.sourceUrl.toLowerCase().endsWith(".zip")) {
    const zipResult = await extractSingleOfficialZip(paper, {
      force: options?.force,
      maxArchiveBytes: options?.maxZipBytes ?? 60 * 1024 * 1024,
    });
    return {
      paper: zipResult.paper,
      questions: zipResult.questions,
      downloaded: zipResult.downloaded,
      error: zipResult.error,
    };
  }

  const headers: Record<string, string> = {};
  if (!options?.force && paper.etag) headers["If-None-Match"] = paper.etag;
  if (!options?.force && paper.lastModified) headers["If-Modified-Since"] = paper.lastModified;

  try {
    const res = await safeOfficialFetch(paper.sourceUrl, {
      method: "GET",
      headers,
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
    });

    if (res.status === 304) {
      return { paper, questions: [], downloaded: false };
    }
    if (!res.ok) {
      return {
        paper: {
          ...paper,
          ingestionStatus: "unavailable_or_failed",
          verificationStatus: "unverified",
          isAvailable: false,
          extractionNote: `Failed to download official PDF (HTTP ${res.status} ${res.statusText}).`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
        error: `HTTP ${res.status}`,
      };
    }

    const rawLen = res.headers.get("content-length");
    const declaredBytes = rawLen && /^\d+$/.test(rawLen) ? Number(rawLen) : undefined;
    if (declaredBytes && declaredBytes > MAX_DIRECT_PDF_BYTES) {
      return {
        paper: {
          ...paper,
          contentLengthBytes: declaredBytes,
          ingestionStatus: "text_requires_review",
          verificationStatus: "unverified",
          isAvailable: true,
          retrievedAt: now,
          extractionNote: `Official PDF is ${(declaredBytes / (1024 * 1024)).toFixed(1)} MB (exceeds ${MAX_DIRECT_PDF_BYTES / (1024 * 1024)} MB automatic extraction limit). Open the official PDF directly.`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
      };
    }

    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAX_DIRECT_PDF_BYTES) {
      return {
        paper: {
          ...paper,
          contentLengthBytes: ab.byteLength,
          ingestionStatus: "text_requires_review",
          verificationStatus: "unverified",
          isAvailable: true,
          retrievedAt: now,
          extractionNote: `Official PDF exceeded automatic extraction size cap (${MAX_DIRECT_PDF_BYTES / (1024 * 1024)} MB).`,
          updatedAt: now,
        },
        questions: [],
        downloaded: false,
      };
    }

    const buffer = new Uint8Array(ab);
    const pdfSha = sha256Hex(buffer);
    const etag = res.headers.get("etag") ?? paper.etag;
    const lastModified = res.headers.get("last-modified") ?? paper.lastModified;

    const pages = await extractPdfPagesFromBuffer(buffer);
    const fallbackCh = FALLBACK_CHAPTER_ID_BY_SUBJECT[paper.subjectId];
    const sourceDocName = decodeURIComponent(paper.sourceUrl.split("/").pop() ?? "official.pdf");
    const extracted = extractQuestionsFromOfficialPdfPages({
      pages,
      paperId: paper.id,
      subjectId: paper.subjectId,
      year: paper.year,
      academicYear: paper.academicYear,
      examType: paper.examType ?? "main_board",
      collectionType: paper.collectionType ?? "board_pyq",
      sourceUrl: paper.sourceUrl,
      sourceArchiveUrl: paper.sourceUrl,
      sourceDocumentName: sourceDocName,
      documentFingerprint: pdfSha,
      extractionMethod: "pdf_text_direct",
      paperSetFallback: paper.paperSet,
      paperCodeHint: paper.paperCode,
      chapterIdFallback: fallbackCh.id,
      chapterTitleFallback: fallbackCh.title,
      verifiedAtIso: now,
    });

    const isVerified = extracted.status === "completed";
    const updatedPaper: PyqPaperRecord = {
      ...paper,
      paperCode: extracted.metadata.paperCode ?? paper.paperCode,
      paperSet: extracted.metadata.paperSet ?? paper.paperSet,
      paperSeries: extracted.metadata.paperSeries ?? paper.paperSeries,
      totalMarks: extracted.metadata.totalMarks ?? paper.totalMarks,
      durationMinutes: extracted.metadata.durationMinutes ?? paper.durationMinutes,
      contentLengthBytes: buffer.byteLength,
      etag,
      lastModified,
      fingerprint: pdfSha,
      retrievedAt: now,
      pageCount: extracted.pageCount,
      discoveredPdfCount: 1,
      extractedSetCount: isVerified ? 1 : 0,
      extractedQuestionCount: extracted.questions.length,
      extractionMethod: isVerified ? "pdf_text_direct" : "none_scanned_ocr_unavailable",
      extractionConfidence: extracted.extractionConfidence,
      isScannedDocument: extracted.isScannedDocument,
      reviewStatus: extracted.reviewStatus,
      ingestionStatus: isVerified ? "text_extraction_completed" : "text_requires_review",
      verificationStatus: isVerified ? "official_verified" : "unverified",
      verifiedAt: isVerified ? now : undefined,
      extractionNote: extracted.confidenceNote,
      isAvailable: true,
      sourceNote: isVerified
        ? `Official CBSE PDF retrieved & verbatim text extracted (${extracted.questions.length} Qs).`
        : "Official CBSE PDF retrieved; text extraction requires review or OCR.",
      updatedAt: now,
    };

    return {
      paper: updatedPaper,
      questions: extracted.questions,
      downloaded: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "PDF extraction error";
    return {
      paper: {
        ...paper,
        ingestionStatus: "text_requires_review",
        verificationStatus: "unverified",
        isAvailable: paper.isAvailable ?? false,
        extractionNote: `Automatic PDF extraction failed: ${msg}`,
        updatedAt: now,
      },
      questions: [],
      downloaded: false,
      error: msg,
    };
  }
}

export function buildCatalogueInventoryAndSummary(
  papers: PyqPaperRecord[],
  extractedQuestions: QuestionRecord[],
  targetSubjects: SubjectId[] = TARGET_PYQ_SUBJECTS,
  targetYears: readonly number[] = TARGET_PYQ_YEARS
): Pick<OfficialPyqCatalogue, "inventory" | "summary"> {
  const boardPapers = papers.filter((p) => (p.collectionType ?? "board_pyq") === "board_pyq");
  const samplePapers = papers.filter((p) => p.collectionType === "sample_paper");
  const mainBoardPapers = boardPapers.filter((p) => (p.examType ?? "main_board") === "main_board");
  const compartmentPapers = boardPapers.filter((p) => p.examType === "compartment");

  const inventory: OfficialPyqInventorySlot[] = [];
  const missingMainSlots: Array<{ subjectId: SubjectId; year: number }> = [];
  const missingCompartmentSlots: Array<{ subjectId: SubjectId; year: number }> = [];

  for (const year of [...targetYears].sort((a, b) => b - a)) {
    for (const subjectId of targetSubjects) {
      const main = mainBoardPapers.find((p) => p.subjectId === subjectId && p.year === year);
      const comptt = compartmentPapers.find((p) => p.subjectId === subjectId && p.year === year);

      const mainStatus = main ? main.ingestionStatus ?? "official_source_confirmed" : "missing";
      const compttStatus = comptt ? comptt.ingestionStatus ?? "official_source_confirmed" : "missing";

      if (!main || mainStatus === "unavailable_or_failed") {
        missingMainSlots.push({ subjectId, year });
      }
      if (!comptt || compttStatus === "unavailable_or_failed") {
        missingCompartmentSlots.push({ subjectId, year });
      }

      inventory.push({
        subjectId,
        year,
        mainBoardPaperId: main?.id,
        mainBoardStatus: mainStatus,
        compartmentPaperId: comptt?.id,
        compartmentStatus: compttStatus,
      });
    }
  }

  return {
    inventory,
    summary: {
      totalBoardPapers: boardPapers.length,
      mainBoardPapers: mainBoardPapers.length,
      compartmentPapers: compartmentPapers.length,
      samplePapers: samplePapers.length,
      retrievedCount: papers.filter(
        (p) =>
          p.ingestionStatus === "official_document_retrieved" ||
          p.ingestionStatus === "text_extraction_completed" ||
          p.ingestionStatus === "text_requires_review"
      ).length,
      textExtractedCount: papers.filter(
        (p) => p.ingestionStatus === "text_extraction_completed"
      ).length,
      requiresReviewCount: papers.filter(
        (p) => p.ingestionStatus === "text_requires_review"
      ).length,
      unavailableCount: papers.filter(
        (p) => p.ingestionStatus === "unavailable_or_failed"
      ).length,
      extractedQuestionCount: extractedQuestions.length,
      officialVerifiedPapers: papers.filter(
        (p) => p.verificationStatus === "official_verified"
      ).length,
      missingMainSlots,
      missingCompartmentSlots,
    },
  };
}

/**
 * End-to-end official CBSE PYQ library discovery, HEAD validation, conditional PDF
 * text extraction, and non-destructive catalogue merge.
 */
export async function runOfficialCbsePyqSync(params?: {
  previousCatalogue?: OfficialPyqCatalogue | null;
  generator?: "server_sync" | "cli_seed";
  extractDirectPdfs?: boolean;
  includeSamplePapers?: boolean;
}): Promise<{
  catalogue: OfficialPyqCatalogue;
  anyNetworkSuccess: boolean;
  failures: string[];
}> {
  const now = new Date().toISOString();
  const prev = params?.previousCatalogue ?? null;
  const extractDirectPdfs = params?.extractDirectPdfs ?? true;
  const includeSamplePapers = params?.includeSamplePapers ?? true;
  const failures: string[] = [];

  const prevPaperById = new Map((prev?.papers ?? []).map((p) => [p.id, p]));
  const prevQuestionsByPaperId = new Map<string, QuestionRecord[]>();
  for (const q of prev?.extractedQuestions ?? []) {
    if (!q.pyqPaperId) continue;
    const list = prevQuestionsByPaperId.get(q.pyqPaperId) ?? [];
    list.push(q);
    prevQuestionsByPaperId.set(q.pyqPaperId, list);
  }

  let anyNetworkSuccess = false;
  let qpLinks: DiscoveredOfficialPaperLink[] = [];
  let msLinks: ReturnType<typeof discoverOfficialMarkingSchemeLinksFromHtml> = [];
  let sqpLinks: DiscoveredOfficialPaperLink[] = [];

  try {
    const qpHtml = await fetchOfficialHtml(CBSE_PYQ_PORTAL_URL);
    qpLinks = discoverOfficialPyqLinksFromHtml(qpHtml, CBSE_PYQ_PORTAL_URL, TARGET_PYQ_YEARS);
    anyNetworkSuccess = true;
  } catch (err) {
    failures.push(
      `Question paper portal failed: ${err instanceof Error ? err.message : "Network error"}`
    );
  }

  try {
    const msHtml = await fetchOfficialHtml(CBSE_MARKING_SCHEME_PORTAL_URL);
    msLinks = discoverOfficialMarkingSchemeLinksFromHtml(
      msHtml,
      CBSE_MARKING_SCHEME_PORTAL_URL,
      TARGET_PYQ_YEARS
    );
    anyNetworkSuccess = true;
  } catch (err) {
    failures.push(
      `Marking scheme portal failed: ${err instanceof Error ? err.message : "Network error"}`
    );
  }

  if (includeSamplePapers) {
    for (const portal of CBSE_ACADEMIC_SQP_PORTALS) {
      try {
        const sqpHtml = await fetchOfficialHtml(portal.url);
        const found = discoverAcademicSamplePaperLinksFromHtml(
          sqpHtml,
          portal.url,
          portal.academicYear,
          portal.year
        );
        sqpLinks.push(...found);
        anyNetworkSuccess = true;
      } catch (err) {
        failures.push(
          `Sample paper portal (${portal.academicYear}) failed: ${
            err instanceof Error ? err.message : "Network error"
          }`
        );
      }
    }
  }

  const msByKey = new Map<string, string>();
  for (const ms of msLinks) {
    const key = `${ms.subjectId}|${ms.year}|${ms.examType}`;
    if (!msByKey.has(key)) msByKey.set(key, ms.url);
  }

  const allDiscovered = [...qpLinks, ...sqpLinks];
  const mergedPaperById = new Map<string, PyqPaperRecord>();
  const mergedQuestionsByPaperId = new Map<string, QuestionRecord[]>();

  // Preserve historical records first so unavailable URLs never delete prior entries.
  for (const existing of prev?.papers ?? []) {
    mergedPaperById.set(existing.id, existing);
    const qs = prevQuestionsByPaperId.get(existing.id);
    if (qs && qs.length > 0) {
      mergedQuestionsByPaperId.set(existing.id, qs);
    }
  }

  const processed = await runWithConcurrency(
    allDiscovered,
    FETCH_CONCURRENCY,
    async (link): Promise<{ paper: PyqPaperRecord; questions: QuestionRecord[] }> => {
      const existing = prevPaperById.get(link.id);
      const msUrl =
        link.collectionType === "board_pyq"
          ? msByKey.get(`${link.subjectId}|${link.year}|${link.examType}`) ??
            existing?.officialMarkingSchemeUrl
          : existing?.officialMarkingSchemeUrl;

      const probe = await probeOfficialDocument(link.url, existing);

      const basePaper: PyqPaperRecord = {
        id: link.id,
        subjectId: link.subjectId,
        year: link.year,
        academicYear: link.academicYear,
        paperSet: existing?.paperSet ?? link.paperSet,
        paperCode: existing?.paperCode ?? link.paperCodeHint,
        paperSeries: existing?.paperSeries,
        title: link.title,
        totalMarks: existing?.totalMarks,
        durationMinutes: existing?.durationMinutes,
        sourceUrl: link.url,
        officialMarkingSchemeUrl: msUrl,
        sourceNote:
          link.collectionType === "sample_paper"
            ? `Official CBSE Academic Sample Question Paper (${link.academicYear}) — stored separately from board exam PYQs.`
            : `Official CBSE Class XII ${TARGET_SUBJECT_LABELS[link.subjectId]} ${link.year} (${
                link.examType === "compartment" ? "Compartment" : "Main Board"
              }).`,
        verificationStatus: existing?.verificationStatus ?? "unverified",
        verifiedAt: existing?.verifiedAt,
        examType: link.examType,
        collectionType: link.collectionType,
        documentFormat: link.documentFormat,
        contentLengthBytes: probe.contentLengthBytes ?? existing?.contentLengthBytes,
        etag: probe.etag ?? existing?.etag,
        lastModified: probe.lastModified ?? existing?.lastModified,
        fingerprint: probe.fingerprint ?? existing?.fingerprint,
        retrievedAt: probe.accessible ? now : existing?.retrievedAt,
        ingestionStatus: existing?.ingestionStatus ?? "official_source_confirmed",
        extractionNote: existing?.extractionNote,
        extractedQuestionCount: existing?.extractedQuestionCount ?? 0,
        pageCount: existing?.pageCount,
        managedBy: "official_cbse_sync",
        officialArchivePageUrl: link.officialArchivePageUrl,
        isAvailable: probe.accessible,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      if (!probe.accessible) {
        failures.push(`Unavailable (${link.url}): ${probe.errorMessage ?? "Unreachable"}`);
        return {
          paper: {
            ...basePaper,
            ingestionStatus: "unavailable_or_failed",
            verificationStatus: existing?.verificationStatus === "official_verified" ? "unverified" : basePaper.verificationStatus,
            verifiedAt: undefined,
            extractionNote: `Official document check failed (${probe.errorMessage ?? `HTTP ${probe.status}`}). Historical record retained.`,
            isAvailable: false,
          },
          questions: prevQuestionsByPaperId.get(link.id) ?? [],
        };
      }

      // Skip re-downloading unchanged direct PDFs if already processed.
      const prevQuestions = prevQuestionsByPaperId.get(link.id) ?? [];
      if (
        probe.notModified &&
        existing &&
        (existing.ingestionStatus === "text_extraction_completed" ||
          existing.ingestionStatus === "text_requires_review")
      ) {
        return { paper: { ...basePaper, retrievedAt: existing.retrievedAt ?? now }, questions: prevQuestions };
      }

      if (link.documentFormat === "zip") {
        // Preserve already-extracted ZIP metadata/questions across sync refreshes.
        if (
          existing &&
          (existing.ingestionStatus === "text_extraction_completed" ||
            existing.ingestionStatus === "text_requires_review")
        ) {
          return {
            paper: {
              ...existing,
              officialMarkingSchemeUrl: msUrl,
              isAvailable: true,
              retrievedAt: existing.retrievedAt ?? now,
              updatedAt: now,
            },
            questions: prevQuestions,
          };
        }
        const sizeMb = basePaper.contentLengthBytes
          ? `${(basePaper.contentLengthBytes / (1024 * 1024)).toFixed(1)} MB`
          : "multi-set";
        return {
          paper: {
            ...basePaper,
            ingestionStatus: "official_document_retrieved",
            verificationStatus: "unverified",
            verifiedAt: undefined,
            extractionNote: `Official CBSE ${sizeMb} ZIP bundle confirmed accessible. Use Extract ZIP or download directly to inspect all paper sets.`,
          },
          questions: prevQuestions,
        };
      }

      // Direct official PDF: extract text when enabled and within safe size limit.
      if (extractDirectPdfs) {
        const extracted = await extractSingleOfficialPdf(basePaper, { force: !probe.notModified });
        if (extracted.error) {
          failures.push(`Extraction warning (${link.url}): ${extracted.error}`);
        }
        return {
          paper: extracted.paper,
          questions: extracted.questions.length > 0 ? extracted.questions : prevQuestions,
        };
      }

      return {
        paper: {
          ...basePaper,
          ingestionStatus: "official_document_retrieved",
          verificationStatus: "unverified",
          verifiedAt: undefined,
          extractionNote: "Official PDF verified accessible; text extraction pending.",
        },
        questions: prevQuestions,
      };
    }
  );

  for (const item of processed) {
    mergedPaperById.set(item.paper.id, item.paper);
    if (item.questions.length > 0) {
      mergedQuestionsByPaperId.set(item.paper.id, item.questions);
    }
  }

  const papers = Array.from(mergedPaperById.values()).sort((a, b) => {
    const aCol = a.collectionType ?? "board_pyq";
    const bCol = b.collectionType ?? "board_pyq";
    if (aCol !== bCol) return aCol === "board_pyq" ? -1 : 1;
    if (a.year !== b.year) return b.year - a.year;
    const aEx = a.examType ?? "main_board";
    const bEx = b.examType ?? "main_board";
    if (aEx !== bEx) return aEx === "main_board" ? -1 : 1;
    return a.subjectId.localeCompare(b.subjectId);
  });

  const extractedQuestions = Array.from(mergedQuestionsByPaperId.values()).flat();
  const { inventory, summary } = buildCatalogueInventoryAndSummary(
    papers,
    extractedQuestions,
    TARGET_PYQ_SUBJECTS,
    TARGET_PYQ_YEARS
  );

  const catalogue: OfficialPyqCatalogue = {
    schema: "study-arc-cbse-pyq-catalogue",
    version: 1,
    generatedAt: now,
    lastSuccessfulSyncAt: anyNetworkSuccess ? now : prev?.lastSuccessfulSyncAt ?? null,
    generator: params?.generator ?? "server_sync",
    portalUrls: {
      questionPapers: CBSE_PYQ_PORTAL_URL,
      markingSchemes: CBSE_MARKING_SCHEME_PORTAL_URL,
      academicSamplePapers: CBSE_ACADEMIC_SQP_PORTALS.map((p) => p.url),
    },
    targetYears: [...TARGET_PYQ_YEARS],
    targetSubjects: [...TARGET_PYQ_SUBJECTS],
    papers,
    extractedQuestions,
    inventory,
    summary,
    failures,
  };

  return { catalogue, anyNetworkSuccess, failures };
}
