import type {
  PyqCollectionType,
  PyqExamType,
  PyqIngestionStatus,
  PyqPaperRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  QuestionVerificationStatus,
  SubjectId,
} from "../types";
import { isValidSubjectId } from "../data/curriculum";

export type PyqProvenanceTier =
  | "official_verified_pyq"
  | "user_entered_pyq"
  | "manual_practice"
  | "ai_generated";

export type PyqCollectionFilter =
  | "all"
  | "board_all"
  | "main_board"
  | "compartment"
  | "sample_paper"
  | "user_entered";

export interface PyqFilterCriteria {
  subjectId?: SubjectId | "all";
  chapterId?: string | "all";
  year?: number | "all";
  collectionFilter?: PyqCollectionFilter;
  paperSet?: string | "all";
  paperId?: string | "all";
  marks?: number | "all";
  difficulty?: QuestionDifficulty | "all";
  category?: QuestionCategory | "all";
  verificationFilter?: PyqProvenanceTier | "pyq_only" | "all";
  searchQuery?: string;
}

export interface PyqPaperFilterCriteria {
  subjectId?: SubjectId | "all";
  year?: number | "all";
  collectionFilter?: PyqCollectionFilter;
  paperSet?: string | "all";
  verificationFilter?: QuestionVerificationStatus | "all";
  ingestionStatus?: PyqIngestionStatus | "all";
  searchQuery?: string;
}

export interface PyqFilterOptions {
  years: number[];
  paperSets: string[];
  marksValues: number[];
}

export interface PyqSubjectDistributionEntry {
  subjectId: SubjectId;
  officialVerified: number;
  userEnteredPyq: number;
  manualPractice: number;
  aiGenerated: number;
  samplePaperQuestions: number;
  totalPyq: number;
}

export interface PyqOverviewStats {
  officialVerifiedPyqs: number;
  userEnteredPyqs: number;
  samplePaperQuestionCount: number;
  manualPracticeCount: number;
  aiGeneratedCount: number;
  totalPapers: number;
  boardPapersCount: number;
  mainBoardPapersCount: number;
  compartmentPapersCount: number;
  samplePapersCount: number;
  userPapersCount: number;
  officialVerifiedPapers: number;
  userEnteredPapers: number;
  availableYears: number[];
  subjectDistribution: PyqSubjectDistributionEntry[];
  recentPapers: PyqPaperRecord[];
}

export const PYQ_PROVENANCE_LABELS: Record<PyqProvenanceTier, string> = {
  official_verified_pyq: "Official Verified PYQ",
  user_entered_pyq: "User-Entered PYQ (Unverified)",
  manual_practice: "Manual Practice",
  ai_generated: "AI-Generated Practice",
};

/**
 * Safely normalizes a numeric or string year into a valid 4-digit integer exam year.
 */
export function normalizeExamYear(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value >= 2000 && value <= 2099) {
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (/^\d{4}$/.test(trimmed)) {
      const parsed = Number(trimmed);
      if (parsed >= 2000 && parsed <= 2099) return parsed;
    }
    const match = trimmed.match(/\b(20\d{2})\b/);
    if (match) {
      const parsed = Number(match[1]);
      if (parsed >= 2000 && parsed <= 2099) return parsed;
    }
  }
  return undefined;
}

export function isSamplePaperRecord(
  record: Pick<PyqPaperRecord | QuestionRecord, "collectionType">
): boolean {
  return record.collectionType === "sample_paper";
}

export function matchesCollectionFilter(
  record: {
    collectionType?: PyqCollectionType;
    examType?: PyqExamType;
    managedBy?: "official_cbse_sync" | "user";
  },
  filter: PyqCollectionFilter = "all"
): boolean {
  if (filter === "all") return true;
  const isSqp = record.collectionType === "sample_paper";
  const isComptt = !isSqp && record.examType === "compartment";
  const isMain = !isSqp && !isComptt;

  if (filter === "sample_paper") return isSqp;
  if (filter === "board_all") return !isSqp;
  if (filter === "compartment") return isComptt;
  if (filter === "main_board") return isMain;
  if (filter === "user_entered") return record.managedBy !== "official_cbse_sync";
  return true;
}

/**
 * Classifies any question into one of four mutually exclusive provenance tiers.
 * Never classifies AI-generated or unverified user entries as official PYQs.
 */
export function classifyQuestionProvenance(
  question: Pick<QuestionRecord, "sourceType" | "verificationStatus">
): PyqProvenanceTier {
  if (question.sourceType === "ai_generated") {
    return "ai_generated";
  }
  if (question.sourceType === "verified_pyq") {
    return question.verificationStatus === "official_verified"
      ? "official_verified_pyq"
      : "user_entered_pyq";
  }
  return "manual_practice";
}

export function getVerificationExplanation(
  question: Pick<
    QuestionRecord,
    "sourceType" | "verificationStatus" | "sourceUrl" | "verifiedAt" | "collectionType"
  >
): string {
  const tier = classifyQuestionProvenance(question);
  if (question.collectionType === "sample_paper") {
    return question.verifiedAt
      ? `Official CBSE Academic Sample Question Paper (SQP) extracted on ${question.verifiedAt.slice(0, 10)}. Stored separately from actual board exam PYQs.`
      : "Official CBSE Academic Sample Question Paper (SQP). Stored separately from actual board exam PYQs.";
  }
  if (tier === "official_verified_pyq") {
    return question.verifiedAt
      ? `Verified against a trusted official CBSE process (${question.verifiedAt.slice(0, 10)}).`
      : "Verified through a trusted official CBSE source check.";
  }
  if (tier === "user_entered_pyq") {
    return question.sourceUrl
      ? "Entered by user with a reference link. A URL alone does not verify official authenticity."
      : "Entered by user. Awaiting verification from an official CBSE source.";
  }
  if (tier === "ai_generated") {
    return "AI-generated practice item. Permanently quarantined from official and user-entered PYQs.";
  }
  return "Locally created practice question (not a previous-year board question).";
}

export function getPaperVerificationLabel(
  status: QuestionVerificationStatus,
  managedBy?: "official_cbse_sync" | "user"
): string {
  if (status === "official_verified") return "Official Verified";
  if (status === "unverified") {
    return managedBy === "official_cbse_sync"
      ? "Official Link · Pending Extraction"
      : "Unverified";
  }
  return "User-Entered (Unverified)";
}

export const INGESTION_STATUS_LABELS: Record<
  PyqIngestionStatus | "missing",
  string
> = {
  official_source_confirmed: "Official Source Confirmed",
  official_document_retrieved: "Official Document Retrieved",
  text_extraction_completed: "Text Extraction Completed",
  text_requires_review: "Requires Review / OCR",
  unavailable_or_failed: "Unavailable / Failed",
  missing: "Not Published / Missing",
};

export function getExamTypeLabel(examType?: PyqExamType): string {
  return examType === "compartment" ? "Compartment" : "Main Board";
}

export function getCollectionTypeLabel(collectionType?: PyqCollectionType): string {
  return collectionType === "sample_paper"
    ? "Official Sample Paper (SQP)"
    : "Board Exam PYQ";
}

export function formatFileSizeBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "Size unavailable";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isValidSafeUrl(raw?: string): boolean {
  if (!raw || !raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeOptionalUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  if (!isValidSafeUrl(trimmed)) {
    throw new Error("URLs must start with https:// or http://");
  }
  return trimmed;
}

export function isValidExamYear(year: number): boolean {
  return Number.isInteger(year) && year >= 2000 && year <= 2099;
}

export function resolveQuestionYear(
  question: QuestionRecord,
  papersById?: Map<string, PyqPaperRecord>
): number | undefined {
  const direct = normalizeExamYear(question.pyqYear);
  if (direct) return direct;
  if (question.pyqPaperId && papersById) {
    const linked = papersById.get(question.pyqPaperId);
    const linkedYear = linked ? normalizeExamYear(linked.year) : undefined;
    if (linkedYear) return linkedYear;
  }
  const fromLabel = normalizeExamYear(question.pyqYearLabel);
  if (fromLabel) return fromLabel;
  return undefined;
}

export function resolveQuestionPaperSet(
  question: QuestionRecord,
  papersById?: Map<string, PyqPaperRecord>
): string | undefined {
  if (question.pyqSetLabel?.trim()) return question.pyqSetLabel.trim();
  if (question.pyqPaperId && papersById) {
    const linked = papersById.get(question.pyqPaperId);
    if (linked?.paperSet?.trim()) return linked.paperSet.trim();
  }
  return undefined;
}

export function hasReliableExplanation(
  question: Pick<QuestionRecord, "explanation" | "markingScheme">
): boolean {
  const hasExp = Boolean(question.explanation && question.explanation.trim().length > 0);
  const hasScheme =
    Array.isArray(question.markingScheme) &&
    question.markingScheme.some((s) => typeof s === "string" && s.trim().length > 0);
  return hasExp || hasScheme;
}

/**
 * Pure, non-mutating multi-criteria filter for Paper Library.
 * Handles normalized numeric years, whitespace-insensitive paper sets,
 * collection separation (Main Board / Compartment / Sample Paper / User-Entered),
 * verification status, ingestion status, and search.
 */
export function filterPyqPapers(
  papers: PyqPaperRecord[],
  criteria: PyqPaperFilterCriteria
): PyqPaperRecord[] {
  const query = criteria.searchQuery?.trim().toLowerCase() ?? "";
  const targetYear =
    criteria.year !== undefined && criteria.year !== "all"
      ? normalizeExamYear(criteria.year)
      : undefined;
  const targetSet =
    criteria.paperSet && criteria.paperSet !== "all"
      ? criteria.paperSet.trim().toLowerCase()
      : undefined;

  return papers.filter((p) => {
    if (
      criteria.collectionFilter &&
      !matchesCollectionFilter(p, criteria.collectionFilter)
    ) {
      return false;
    }
    if (
      criteria.subjectId &&
      criteria.subjectId !== "all" &&
      p.subjectId !== criteria.subjectId
    ) {
      return false;
    }
    if (targetYear !== undefined) {
      const pYear = normalizeExamYear(p.year);
      if (pYear !== targetYear) return false;
    }
    if (targetSet !== undefined) {
      const pSet = p.paperSet?.trim().toLowerCase();
      if (!pSet || pSet !== targetSet) return false;
    }
    if (
      criteria.verificationFilter &&
      criteria.verificationFilter !== "all" &&
      p.verificationStatus !== criteria.verificationFilter
    ) {
      return false;
    }
    if (
      criteria.ingestionStatus &&
      criteria.ingestionStatus !== "all" &&
      p.ingestionStatus !== criteria.ingestionStatus
    ) {
      return false;
    }
    if (query) {
      const haystack = [
        p.title,
        p.subjectId,
        p.subjectId.replace(/_/g, " "),
        String(p.year),
        p.academicYear ?? "",
        p.paperSet ?? "",
        p.paperCode ?? "",
        p.paperSeries ?? "",
        p.examType ?? "",
        p.collectionType ?? "",
        p.sourceNote ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

/**
 * Pure, non-mutating multi-criteria filter for the PYQ Centre Question Browser
 * and PYQ Practice Mode. Strictly separates Sample Papers (SQPs) from Board PYQs.
 */
export function filterPyqQuestions(
  questions: QuestionRecord[],
  criteria: PyqFilterCriteria,
  papers: PyqPaperRecord[] = []
): QuestionRecord[] {
  const papersById = new Map(papers.map((p) => [p.id, p]));
  const query = criteria.searchQuery?.trim().toLowerCase() ?? "";
  const targetYear =
    criteria.year !== undefined && criteria.year !== "all"
      ? normalizeExamYear(criteria.year)
      : undefined;
  const targetSet =
    criteria.paperSet && criteria.paperSet !== "all"
      ? criteria.paperSet.trim().toLowerCase()
      : undefined;

  return questions.filter((q) => {
    const linkedPaper = q.pyqPaperId ? papersById.get(q.pyqPaperId) : undefined;
    const effectiveCollection = q.collectionType ?? linkedPaper?.collectionType;
    const effectiveExamType = q.examType ?? linkedPaper?.examType;
    const effectiveManagedBy = q.managedBy ?? linkedPaper?.managedBy;
    const isSqp = effectiveCollection === "sample_paper";
    const tier = classifyQuestionProvenance(q);

    // Explicit collection filter
    if (
      criteria.collectionFilter &&
      criteria.collectionFilter !== "all" &&
      !matchesCollectionFilter(
        {
          collectionType: effectiveCollection,
          examType: effectiveExamType,
          managedBy: effectiveManagedBy,
        },
        criteria.collectionFilter
      )
    ) {
      return false;
    }

    if (criteria.verificationFilter && criteria.verificationFilter !== "all") {
      if (criteria.verificationFilter === "pyq_only") {
        // Sample papers must NEVER appear as actual board PYQs.
        if (isSqp) return false;
        if (tier !== "official_verified_pyq" && tier !== "user_entered_pyq") {
          return false;
        }
      } else if (criteria.verificationFilter === "official_verified_pyq") {
        // When browsing official verified PYQs without explicitly choosing sample_paper,
        // keep Sample Papers out so counts match actual board PYQs.
        if (criteria.collectionFilter !== "sample_paper" && isSqp) return false;
        if (tier !== "official_verified_pyq") return false;
      } else if (tier !== criteria.verificationFilter) {
        return false;
      }
    }

    if (criteria.subjectId && criteria.subjectId !== "all" && q.subjectId !== criteria.subjectId) {
      return false;
    }

    if (criteria.chapterId && criteria.chapterId !== "all") {
      if (criteria.chapterId === "unmapped") {
        const isUnmapped =
          q.chapterMappingStatus === "unmapped_pending_review" ||
          q.chapterId.endsWith("-official-pyq");
        if (!isUnmapped) return false;
      } else if (q.chapterId !== criteria.chapterId) {
        return false;
      }
    }

    if (criteria.paperId && criteria.paperId !== "all" && q.pyqPaperId !== criteria.paperId) {
      return false;
    }

    if (targetYear !== undefined) {
      const qYear = resolveQuestionYear(q, papersById);
      if (qYear !== targetYear) return false;
    }

    if (targetSet !== undefined) {
      const qSet = resolveQuestionPaperSet(q, papersById);
      if (!qSet || qSet.trim().toLowerCase() !== targetSet) {
        return false;
      }
    }

    if (criteria.marks !== undefined && criteria.marks !== "all") {
      if (Number(q.marks) !== Number(criteria.marks)) return false;
    }

    if (criteria.difficulty && criteria.difficulty !== "all" && q.difficulty !== criteria.difficulty) {
      return false;
    }

    if (criteria.category && criteria.category !== "all" && q.category !== criteria.category) {
      return false;
    }

    if (query) {
      const haystack = [
        q.prompt,
        q.topic,
        q.chapterTitle,
        q.pyqYearLabel ?? "",
        q.pyqPaperCode ?? "",
        q.pyqSetLabel ?? "",
        linkedPaper?.title ?? "",
        linkedPaper?.paperCode ?? "",
        ...(q.conceptTags ?? []),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

export function extractPyqFilterOptions(
  questions: QuestionRecord[],
  papers: PyqPaperRecord[]
): PyqFilterOptions {
  const papersById = new Map(papers.map((p) => [p.id, p]));
  const yearSet = new Set<number>();
  const setLabelSet = new Set<string>();
  const marksSet = new Set<number>();

  for (const paper of papers) {
    const y = normalizeExamYear(paper.year);
    if (y) yearSet.add(y);
    if (paper.paperSet?.trim()) setLabelSet.add(paper.paperSet.trim());
  }
  for (const q of questions) {
    if (typeof q.marks === "number" && Number.isFinite(q.marks)) {
      marksSet.add(q.marks);
    }
    const tier = classifyQuestionProvenance(q);
    if (tier === "official_verified_pyq" || tier === "user_entered_pyq") {
      const y = resolveQuestionYear(q, papersById);
      if (y) yearSet.add(y);
      const s = resolveQuestionPaperSet(q, papersById);
      if (s) setLabelSet.add(s);
    }
  }

  return {
    years: Array.from(yearSet).sort((a, b) => b - a),
    paperSets: Array.from(setLabelSet).sort((a, b) => a.localeCompare(b)),
    marksValues: Array.from(marksSet).sort((a, b) => a - b),
  };
}

export function buildPyqOverviewStats(
  questions: QuestionRecord[],
  papers: PyqPaperRecord[],
  subjectIds: SubjectId[]
): PyqOverviewStats {
  const papersById = new Map(papers.map((p) => [p.id, p]));
  const bySubject = new Map<SubjectId, PyqSubjectDistributionEntry>();

  for (const sid of subjectIds) {
    bySubject.set(sid, {
      subjectId: sid,
      officialVerified: 0,
      userEnteredPyq: 0,
      manualPractice: 0,
      aiGenerated: 0,
      samplePaperQuestions: 0,
      totalPyq: 0,
    });
  }

  let officialVerifiedPyqs = 0;
  let userEnteredPyqs = 0;
  let samplePaperQuestionCount = 0;
  let manualPracticeCount = 0;
  let aiGeneratedCount = 0;
  const yearSet = new Set<number>();

  let boardPapersCount = 0;
  let mainBoardPapersCount = 0;
  let compartmentPapersCount = 0;
  let samplePapersCount = 0;
  let userPapersCount = 0;

  for (const paper of papers) {
    const y = normalizeExamYear(paper.year);
    if (y) yearSet.add(y);
    if (paper.managedBy !== "official_cbse_sync") userPapersCount += 1;
    if (paper.collectionType === "sample_paper") {
      samplePapersCount += 1;
    } else {
      boardPapersCount += 1;
      if (paper.examType === "compartment") compartmentPapersCount += 1;
      else mainBoardPapersCount += 1;
    }
  }

  for (const q of questions) {
    const tier = classifyQuestionProvenance(q);
    const linkedPaper = q.pyqPaperId ? papersById.get(q.pyqPaperId) : undefined;
    const isSqp = (q.collectionType ?? linkedPaper?.collectionType) === "sample_paper";

    let entry = bySubject.get(q.subjectId);
    if (!entry) {
      entry = {
        subjectId: q.subjectId,
        officialVerified: 0,
        userEnteredPyq: 0,
        manualPractice: 0,
        aiGenerated: 0,
        samplePaperQuestions: 0,
        totalPyq: 0,
      };
      bySubject.set(q.subjectId, entry);
    }

    if (isSqp) {
      samplePaperQuestionCount += 1;
      entry.samplePaperQuestions += 1;
    } else if (tier === "official_verified_pyq") {
      officialVerifiedPyqs += 1;
      entry.officialVerified += 1;
      entry.totalPyq += 1;
      const y = resolveQuestionYear(q, papersById);
      if (y) yearSet.add(y);
    } else if (tier === "user_entered_pyq") {
      userEnteredPyqs += 1;
      entry.userEnteredPyq += 1;
      entry.totalPyq += 1;
      const y = resolveQuestionYear(q, papersById);
      if (y) yearSet.add(y);
    } else if (tier === "ai_generated") {
      aiGeneratedCount += 1;
      entry.aiGenerated += 1;
    } else {
      manualPracticeCount += 1;
      entry.manualPractice += 1;
    }
  }

  const officialVerifiedPapers = papers.filter(
    (p) => p.verificationStatus === "official_verified"
  ).length;

  const recentPapers = [...papers]
    .sort((a, b) => {
      const ay = normalizeExamYear(a.year) ?? 0;
      const by = normalizeExamYear(b.year) ?? 0;
      if (ay !== by) return by - ay;
      return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
    })
    .slice(0, 6);

  return {
    officialVerifiedPyqs,
    userEnteredPyqs,
    samplePaperQuestionCount,
    manualPracticeCount,
    aiGeneratedCount,
    totalPapers: papers.length,
    boardPapersCount,
    mainBoardPapersCount,
    compartmentPapersCount,
    samplePapersCount,
    userPapersCount,
    officialVerifiedPapers,
    userEnteredPapers: papers.length - officialVerifiedPapers,
    availableYears: Array.from(yearSet).sort((a, b) => b - a),
    subjectDistribution: Array.from(bySubject.values()),
    recentPapers,
  };
}

/**
 * Selects a deduplicated set of Board PYQ questions for Practice Mode.
 * Never includes AI-generated, manual-local, or Official Sample Paper (SQP) items.
 */
export function buildPyqPracticeSelection(
  questions: QuestionRecord[],
  papers: PyqPaperRecord[],
  criteria: Omit<PyqFilterCriteria, "verificationFilter" | "collectionFilter">,
  count: number
): QuestionRecord[] {
  const safeCount = Math.max(1, Math.min(50, Math.round(count || 10)));
  const pool = filterPyqQuestions(
    questions,
    {
      ...criteria,
      collectionFilter: "board_all",
      verificationFilter: "pyq_only",
    },
    papers
  );

  const seen = new Set<string>();
  const papersById = new Map(papers.map((p) => [p.id, p]));
  const deduped: QuestionRecord[] = [];
  for (const q of pool) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    deduped.push(q);
  }

  deduped.sort((a, b) => {
    const aOfficial = classifyQuestionProvenance(a) === "official_verified_pyq" ? 1 : 0;
    const bOfficial = classifyQuestionProvenance(b) === "official_verified_pyq" ? 1 : 0;
    if (aOfficial !== bOfficial) return bOfficial - aOfficial;
    const aYear = resolveQuestionYear(a, papersById) ?? 0;
    const bYear = resolveQuestionYear(b, papersById) ?? 0;
    if (aYear !== bYear) return bYear - aYear;
    return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
  });

  return deduped.slice(0, safeCount);
}

export function validatePyqPaperFields(input: {
  subjectId: SubjectId;
  year: number;
  academicYear: string;
  paperSet: string;
  title: string;
  sourceUrl?: string;
  officialMarkingSchemeUrl?: string;
}): void {
  if (!isValidSubjectId(input.subjectId)) {
    throw new Error("Please select a valid subject.");
  }
  if (!isValidExamYear(input.year)) {
    throw new Error("Examination year must be a valid 4-digit year (2000–2099).");
  }
  if (!input.academicYear.trim()) {
    throw new Error("Academic year is required (e.g., 2023-24).");
  }
  if (!input.paperSet.trim()) {
    throw new Error("Paper set is required (e.g., Set-1).");
  }
  if (!input.title.trim()) {
    throw new Error("Paper title is required.");
  }
  normalizeOptionalUrl(input.sourceUrl);
  normalizeOptionalUrl(input.officialMarkingSchemeUrl);
}
