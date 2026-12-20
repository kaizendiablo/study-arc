import type {
  PyqCollectionType,
  PyqExamType,
  QuestionCategory,
  QuestionRecord,
  SubjectId,
} from "../types";
import type { ExtractedPdfPage } from "../curriculum/cbseParser";

export interface ExtractedPaperMetadata {
  paperCode?: string;
  paperSet?: string;
  paperSeries?: string;
  totalMarks?: number;
  durationMinutes?: number;
}

export interface OfficialPdfExtractionResult {
  status: "completed" | "requires_review";
  isScannedDocument: boolean;
  extractionConfidence: "high" | "medium" | "low";
  reviewStatus:
    | "official_document_retrieved"
    | "question_extracted"
    | "officially_verified";
  confidenceNote: string;
  selectableCharCount: number;
  asciiCharCount: number;
  pageCount: number;
  metadata: ExtractedPaperMetadata;
  questions: QuestionRecord[];
}

function stripPuaAndControl(text: string): string {
  // Remove Unicode Private Use Area glyphs emitted by legacy Hindi PDF fonts (e.g. KrutiDev)
  // while preserving standard ASCII, math symbols, and clean punctuation.
  return text.replace(/[\uE000-\uF8FF]/g, "").replace(/\s+/g, " ").trim();
}

function isLikelyEnglishPage(text: string): boolean {
  const asciiLetters = (text.match(/[A-Za-z]/g) ?? []).length;
  const puaChars = (text.match(/[\uE000-\uF8FF]/g) ?? []).length;
  if (asciiLetters < 80) return false;
  if (puaChars > asciiLetters * 0.45) return false;
  return true;
}

/**
 * Extracts paper-level metadata ONLY when explicitly present in the PDF text.
 * Never invents missing codes, sets, series, marks, or duration.
 */
export function extractMetadataFromPdfPages(
  pages: ExtractedPdfPage[]
): ExtractedPaperMetadata {
  const headText = pages
    .slice(0, 3)
    .map((p) => stripPuaAndControl(p.text))
    .join("\n");

  const meta: ExtractedPaperMetadata = {};

  // Match official CBSE Q.P. Code patterns like "55/1/1", "75/S", "1/S/2", "91/S", "91", "75"
  // Ignore stray 3-digit numbers (>100) from font artifacts or page counts.
  const structuredMatch = headText.match(/\b([1-9][0-9]?\/[1-9S]\/[1-4]|[1-9][0-9]?\/S)\b/i);
  if (structuredMatch?.[1]) {
    meta.paperCode = structuredMatch[1].trim().toUpperCase();
  } else {
    const codeMatch = headText.match(
      /(?:Q\.?\s*P\.?\s*Code|Code\s*No\.?)\s*[:\-–>]?\s*([1-9][0-9]?(?:\/[0-9S]{1,2}){0,2})\b/i
    );
    if (codeMatch?.[1]) {
      const candidate = codeMatch[1].trim().toUpperCase();
      const leadNum = Number(candidate.split("/")[0]);
      if (Number.isFinite(leadNum) && leadNum >= 1 && leadNum <= 99) {
        meta.paperCode = candidate;
      }
    } else {
      const page1Head = stripPuaAndControl(pages[0]?.text ?? "").slice(0, 120);
      const stampMatch = page1Head.match(/^([1-9][0-9]?(?:\/[0-9S]{1,2}){0,2})\s+(?:Page\s+\d+|\{)/i);
      if (stampMatch?.[1]) {
        const candidate = stampMatch[1].trim().toUpperCase();
        const leadNum = Number(candidate.split("/")[0]);
        if (Number.isFinite(leadNum) && leadNum >= 1 && leadNum <= 99) {
          meta.paperCode = candidate;
        }
      }
    }
  }

  // Handle "SET - 4", "SET – 1", "SET ~ 4", "Set : 2"
  const setMatch = headText.match(/\bSET\s*[-–~:]?\s*([1-4])\b/i);
  if (setMatch?.[1]) {
    meta.paperSet = `Set-${setMatch[1]}`;
  }

  const seriesMatch = headText.match(/\bSeries\s*[:\-~]?\s*(%?([A-Z0-9]{2,6}(?:\/[A-Z0-9]+)?))/i);
  if (seriesMatch?.[2]) {
    meta.paperSeries = seriesMatch[2].trim();
  }

  const marksMatch = headText.match(/Maximum\s+Marks\s*[:\-]?\s*(\d{2,3})\b/i);
  if (marksMatch?.[1]) {
    const val = Number(marksMatch[1]);
    if (val >= 20 && val <= 100) meta.totalMarks = val;
  }

  const timeMatch = headText.match(
    /Time\s*(?:allowed)?\s*[:\-]?\s*(\d)\s*(?:hours?|hrs?)(?:\s*(\d{1,2})\s*(?:min|minutes?))?/i
  );
  if (timeMatch?.[1]) {
    const hrs = Number(timeMatch[1]);
    const mins = timeMatch[2] ? Number(timeMatch[2]) : 0;
    if (hrs >= 1 && hrs <= 4) {
      meta.durationMinutes = hrs * 60 + mins;
    }
  }

  return meta;
}

function inferCategoryFromMarksAndOptions(
  marks: number,
  options: string[] | undefined,
  prompt: string
): QuestionCategory {
  if (options && options.length >= 2) {
    if (/assertion\s*\(A\)|reason\s*\(R\)/i.test(prompt)) {
      return "Assertion and Reason";
    }
    return "MCQ";
  }
  if (marks === 4 || /case[\s-]*study|read the following passage/i.test(prompt)) {
    return "Case-Based";
  }
  if (marks >= 5) return "Long Answer";
  return "Short Answer";
}

function cleanTrailingMarks(line: string): { text: string; marks?: number } {
  // Matches trailing CBSE marks indicator like "...? 1" or "... . [3]" or "... 2+3=5"
  const bracketed = line.match(/^(.*?)\s*\[\s*(\d{1,2})\s*\]\s*$/);
  if (bracketed) {
    const m = Number(bracketed[2]);
    if (m >= 1 && m <= 12) return { text: bracketed[1].trim(), marks: m };
  }
  const sumExpr = line.match(/^(.*?[?.:)])\s+(\d(?:\s*\+\s*\d){1,3})\s*=\s*(\d{1,2})\s*$/);
  if (sumExpr) {
    const m = Number(sumExpr[3]);
    if (m >= 1 && m <= 12) return { text: sumExpr[1].trim(), marks: m };
  }
  const plain = line.match(/^(.*?[?.:)])\s+(\d{1,2})\s*$/);
  if (plain) {
    const m = Number(plain[2]);
    if (m >= 1 && m <= 12) return { text: plain[1].trim(), marks: m };
  }
  return { text: line.trim() };
}

function parseExplicitSubpartMarks(text: string): number | undefined {
  // Detect explicit CBSE subpart marks such as "(a) ... 1 (b) ... 2" or "(i) ... 1 (ii) ... 1"
  const matches = Array.from(text.matchAll(/\((?:[a-e]|i{1,3}|iv|v)\)\s+[^()]{8,300}?[?.:)]\s+(\d)\b/gi));
  if (matches.length < 2) return undefined;
  const total = matches.reduce((sum, m) => sum + Number(m[1]), 0);
  if (total >= 2 && total <= 12) return total;
  return undefined;
}

function extractOptionsFromBlock(blockText: string): {
  stem: string;
  options?: string[];
} {
  // Require all 4 markers (A), (B), (C), (D) in sequence to avoid false positives.
  const optRegex = /\(([A-D])\)\s*/g;
  const markers: Array<{ letter: string; start: number; end: number }> = [];
  let m: RegExpExecArray | null = null;
  while ((m = optRegex.exec(blockText)) !== null) {
    markers.push({
      letter: m[1].toUpperCase(),
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  for (let i = markers.length - 4; i >= 0; i--) {
    if (
      markers[i].letter === "A" &&
      markers[i + 1].letter === "B" &&
      markers[i + 2].letter === "C" &&
      markers[i + 3].letter === "D"
    ) {
      const stem = blockText.slice(0, markers[i].start).trim();
      const optA = blockText.slice(markers[i].end, markers[i + 1].start).trim();
      const optB = blockText.slice(markers[i + 1].end, markers[i + 2].start).trim();
      const optC = blockText.slice(markers[i + 2].end, markers[i + 3].start).trim();
      const optD = blockText.slice(markers[i + 3].end).trim();
      if (stem && optA && optB && optC && optD) {
        return { stem, options: [optA, optB, optC, optD] };
      }
    }
  }

  return { stem: blockText.trim() };
}

/**
 * Extracts original English-side questions from official CBSE PDF text pages.
 * Strictly avoids paraphrasing, fabricating answers/explanations/marks, or
 * silently promoting scanned / low-confidence PDFs to verified status.
 */
export function extractQuestionsFromOfficialPdfPages(params: {
  pages: ExtractedPdfPage[];
  paperId: string;
  idPrefix?: string;
  subjectId: SubjectId;
  year: number;
  academicYear: string;
  examType: PyqExamType;
  collectionType: PyqCollectionType;
  sourceUrl: string;
  sourceArchiveUrl?: string;
  sourceDocumentName?: string;
  documentFingerprint?: string;
  extractionMethod?: "pdf_text_direct" | "pdf_text_from_zip";
  paperSetFallback: string;
  paperCodeHint?: string;
  chapterIdFallback: string;
  chapterTitleFallback: string;
  verifiedAtIso: string;
}): OfficialPdfExtractionResult {
  const selectableCharCount = params.pages.reduce(
    (sum, p) => sum + stripPuaAndControl(p.text).length,
    0
  );
  const asciiCharCount = params.pages.reduce(
    (sum, p) => sum + (stripPuaAndControl(p.text).match(/[A-Za-z]/g) ?? []).length,
    0
  );
  const metadata = extractMetadataFromPdfPages(params.pages);
  // Prefer structured filename hint (e.g. "55/1/2") when PDF header lacks a slash code.
  if (params.paperCodeHint && (!metadata.paperCode || !metadata.paperCode.includes("/"))) {
    metadata.paperCode = params.paperCodeHint;
  }

  if (selectableCharCount < 300 || asciiCharCount < 150) {
    return {
      status: "requires_review",
      isScannedDocument: true,
      extractionConfidence: "low",
      reviewStatus: "official_document_retrieved",
      confidenceNote:
        "This official CBSE PDF appears to be scanned/image-based (insufficient selectable text). Automated OCR is not available in this environment, so the original PDF is retained for manual review without fabricating question text.",
      selectableCharCount,
      asciiCharCount,
      pageCount: params.pages.length,
      metadata,
      questions: [],
    };
  }

  const englishPages = params.pages.filter((p) => isLikelyEnglishPage(p.text));
  if (englishPages.length === 0) {
    return {
      status: "requires_review",
      isScannedDocument: false,
      extractionConfidence: "low",
      reviewStatus: "official_document_retrieved",
      confidenceNote:
        "Selectable text could not be confidently identified as English exam content. Retained for manual review.",
      selectableCharCount,
      asciiCharCount,
      pageCount: params.pages.length,
      metadata,
      questions: [],
    };
  }

  interface RawChunk {
    questionNumber: string;
    sectionTag?: string;
    pageNumber: number;
    lines: string[];
  }

  const chunks: RawChunk[] = [];
  let currentSection: string | undefined;
  let current: RawChunk | null = null;
  let inInstructions = true;

  for (const page of englishPages) {
    const lines = page.text
      .split(/\r?\n/)
      .map((l) => stripPuaAndControl(l))
      .filter(Boolean);

    for (const line of lines) {
      if (
        /^(?:\d+(?:\/[0-9S]+)*\s+)?Page\s+\d+\s+of\s+\d+/i.test(line) ||
        /^P\.?\s*T\.?\s*O\.?$/i.test(line) ||
        /^#+$/.test(line) ||
        /^~+$/.test(line)
      ) {
        continue;
      }

      const secMatch = line.match(/^SECTION\s*[–—\-:]?\s*([A-E])\b/i);
      if (secMatch) {
        if (current) {
          chunks.push(current);
          current = null;
        }
        currentSection = `Section ${secMatch[1].toUpperCase()}`;
        inInstructions = false;
        continue;
      }

      if (inInstructions) continue;

      if (/^\(All Questions are compulsory/i.test(line)) continue;
      if (/\(For Visually Impaired Candidates/i.test(line)) {
        if (current) {
          chunks.push(current);
          current = null;
        }
        continue;
      }

      const qStart = line.match(/^(\d{1,2})\.\s+(.+)$/);
      if (qStart) {
        const qNum = Number(qStart[1]);
        if (qNum >= 1 && qNum <= 45) {
          if (current) chunks.push(current);
          current = {
            questionNumber: String(qNum),
            sectionTag: currentSection,
            pageNumber: page.pageNumber,
            lines: [qStart[2].trim()],
          };
          continue;
        }
      }

      if (current) {
        current.lines.push(line);
      }
    }
  }
  if (current) chunks.push(current);

  // Deduplicate by question number (keep the longest/cleanest block per Q#)
  const byQNum = new Map<string, RawChunk>();
  for (const ch of chunks) {
    const prev = byQNum.get(ch.questionNumber);
    if (!prev || ch.lines.join(" ").length > prev.lines.join(" ").length) {
      byQNum.set(ch.questionNumber, ch);
    }
  }

  const ordered = Array.from(byQNum.values()).sort(
    (a, b) => Number(a.questionNumber) - Number(b.questionNumber)
  );

  const effectiveMethod = params.extractionMethod ?? "pdf_text_direct";
  const effectiveSet = metadata.paperSet ?? params.paperSetFallback;
  const effectiveIdPrefix = params.idPrefix ?? params.paperId;

  const questions: QuestionRecord[] = [];
  for (const ch of ordered) {
    const combinedRaw = ch.lines.join(" ").replace(/\s+/g, " ").trim();
    if (combinedRaw.length < 15) continue;

    // Split explicit OR internal choice line if present
    const orSplit = combinedRaw.split(/\s+\bOR\b\s+/);
    const primaryRaw = orSplit[0].trim();
    const internalChoiceText =
      orSplit.length > 1 ? orSplit.slice(1).join(" OR ").trim() : undefined;

    const marksParsed = cleanTrailingMarks(primaryRaw);
    const { stem: rawStem, options } = extractOptionsFromBlock(marksParsed.text);
    const stemMarksParsed =
      options && !marksParsed.marks
        ? cleanTrailingMarks(rawStem)
        : { text: rawStem, marks: marksParsed.marks };
    let finalPrompt = stemMarksParsed.text.trim();
    // On 4-option MCQs, strip trailing standalone mark digit (e.g. "... is 1" or "... then 1").
    let mcqTrailingMark: number | undefined;
    if (options && options.length === 4) {
      const m = finalPrompt.match(/^(.*\S)\s+1$/);
      if (m && m[1].length >= 12 && !/\b(?:equals|value|degree|number|order|index|rank|term|row|column|set|part|type|law|no|fig|eq|is\s+equal\s+to)\s*$/i.test(m[1])) {
        finalPrompt = m[1].trim();
        mcqTrailingMark = 1;
      }
    }
    if (finalPrompt.length < 12) continue;

    // Only accept questions whose marks are explicitly extracted from the document
    // (sum of explicit subpart marks when present, direct trailing marks, or 1 for 4-option CBSE MCQs).
    const subpartMarksSum = parseExplicitSubpartMarks(primaryRaw);
    let extractedMarks =
      subpartMarksSum ??
      marksParsed.marks ??
      stemMarksParsed.marks ??
      mcqTrailingMark;
    if (!extractedMarks && options && options.length === 4) {
      extractedMarks = 1;
    }
    if (!extractedMarks) {
      continue;
    }

    const category = inferCategoryFromMarksAndOptions(
      extractedMarks,
      options,
      finalPrompt
    );
    const id = `${effectiveIdPrefix}-q${ch.questionNumber}`;

    questions.push({
      id,
      subjectId: params.subjectId,
      chapterId: params.chapterIdFallback,
      chapterTitle: params.chapterTitleFallback,
      topic: ch.sectionTag ? `${ch.sectionTag} · Q${ch.questionNumber}` : `Q${ch.questionNumber}`,
      category,
      difficulty: "Board Level",
      marks: extractedMarks,
      prompt: finalPrompt,
      options,
      // Official question papers do not contain answer keys or marking schemes.
      // Leave blank explicitly — never fabricate answers or explanations.
      correctAnswerText: "",
      markingScheme: [],
      explanation: "",
      conceptTags: [
        params.collectionType === "sample_paper" ? "Official SQP" : "Official PYQ",
        String(params.year),
        ...(ch.sectionTag ? [ch.sectionTag] : []),
      ],
      sourceType: "verified_pyq",
      sourceNote: params.sourceDocumentName
        ? `Extracted verbatim from ${params.sourceDocumentName} (page ${ch.pageNumber})`
        : `Extracted verbatim from official CBSE PDF (page ${ch.pageNumber})`,
      pyqPaperId: params.paperId,
      pyqYear: params.year,
      pyqYearLabel: `CBSE ${params.year}${effectiveSet ? ` ${effectiveSet}` : ""}`,
      pyqSetLabel: effectiveSet,
      pyqPaperCode: metadata.paperCode,
      verificationStatus: "official_verified",
      sourceUrl: params.sourceUrl,
      sourceArchiveUrl: params.sourceArchiveUrl ?? params.sourceUrl,
      sourceDocumentName: params.sourceDocumentName,
      documentFingerprint: params.documentFingerprint,
      verifiedAt: params.verifiedAtIso,
      academicYear: params.academicYear,
      sectionTag: ch.sectionTag,
      sourcePageNumber: ch.pageNumber,
      questionNumber: ch.questionNumber,
      hasInternalChoice: Boolean(internalChoiceText),
      internalChoiceText,
      examType: params.examType,
      collectionType: params.collectionType,
      managedBy: "official_cbse_sync",
      extractionMethod: effectiveMethod,
      extractionConfidence: "high",
      reviewStatus: "officially_verified",
      chapterMappingStatus: "unmapped_pending_review",
      bookmarked: false,
      createdAt: params.verifiedAtIso,
      updatedAt: params.verifiedAtIso,
    });
  }

  // Require at least 5 cleanly extracted questions to mark text extraction completed.
  if (questions.length >= 5) {
    return {
      status: "completed",
      isScannedDocument: false,
      extractionConfidence: "high",
      reviewStatus: "officially_verified",
      confidenceNote: `Extracted ${questions.length} verbatim English question(s) from ${englishPages.length} English text page(s). Answer keys and explanations remain blank unless sourced from an official marking scheme.`,
      selectableCharCount,
      asciiCharCount,
      pageCount: params.pages.length,
      metadata,
      questions,
    };
  }

  return {
    status: "requires_review",
    isScannedDocument: false,
    extractionConfidence: "low",
    reviewStatus: "official_document_retrieved",
    confidenceNote:
      questions.length > 0
        ? `Only ${questions.length} question(s) met verbatim extraction thresholds; retained document for manual review without claiming complete extraction.`
        : "PDF contains selectable text, but automatic question segmentation did not meet confidence thresholds. Retained for manual review.",
    selectableCharCount,
    asciiCharCount,
    pageCount: params.pages.length,
    metadata,
    questions: [],
  };
}
