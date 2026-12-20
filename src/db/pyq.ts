import type {
  OfficialPyqCatalogue,
  PyqPaperRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectId,
} from "../types";
import {
  normalizeOptionalUrl,
  validatePyqPaperFields,
} from "../pyq/pyqRepository";
import { enforceQuestionProvenance } from "./academic";
import { nextUniqueTxId } from "./helpers";
import { db, type StudyArcDatabase } from "./schema";

export interface PyqPaperInput {
  subjectId: SubjectId;
  year: number;
  academicYear: string;
  paperSet: string;
  paperCode?: string;
  title: string;
  totalMarks?: number;
  durationMinutes?: number;
  sourceUrl?: string;
  officialMarkingSchemeUrl?: string;
  sourceNote?: string;
}

export interface PyqQuestionInput {
  pyqPaperId?: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  topic: string;
  category: QuestionCategory;
  difficulty: QuestionDifficulty;
  marks: number;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  correctAnswerText: string;
  markingScheme?: string[];
  explanation?: string;
  conceptTags?: string[];
  pyqYearLabel?: string;
  pyqYear?: number;
  pyqSetLabel?: string;
  pyqPaperCode?: string;
  sourceUrl?: string;
  sourceNote?: string;
  sectionTag?: string;
}

/**
 * Creates a user-entered PYQ paper record.
 * Never auto-assigns `official_verified` — URLs alone do not prove authenticity.
 */
export async function createPyqPaper(
  input: PyqPaperInput,
  targetDb: StudyArcDatabase = db
): Promise<PyqPaperRecord> {
  validatePyqPaperFields(input);
  const now = new Date().toISOString();
  const safeTotalMarks =
    typeof input.totalMarks === "number" && Number.isFinite(input.totalMarks) && input.totalMarks > 0
      ? Math.min(200, Math.round(input.totalMarks))
      : undefined;
  const safeDuration =
    typeof input.durationMinutes === "number" &&
    Number.isFinite(input.durationMinutes) &&
    input.durationMinutes > 0
      ? Math.min(360, Math.round(input.durationMinutes))
      : undefined;

  const record: PyqPaperRecord = {
    id: nextUniqueTxId("pyq-paper"),
    subjectId: input.subjectId,
    year: Math.round(input.year),
    academicYear: input.academicYear.trim(),
    paperSet: input.paperSet.trim(),
    paperCode: input.paperCode?.trim() || undefined,
    title: input.title.trim(),
    totalMarks: safeTotalMarks,
    durationMinutes: safeDuration,
    sourceUrl: normalizeOptionalUrl(input.sourceUrl),
    officialMarkingSchemeUrl: normalizeOptionalUrl(input.officialMarkingSchemeUrl),
    sourceNote: input.sourceNote?.trim() || "User-entered paper record (unverified)",
    // User-created papers must NEVER self-assign official_verified.
    verificationStatus: "user_entered",
    verifiedAt: undefined,
    createdAt: now,
    updatedAt: now,
  };

  await targetDb.pyqPapers.put(record);
  return record;
}

/**
 * Updates a PYQ paper record.
 * Any user edit keeps/resets verificationStatus to `user_entered` and clears `verifiedAt`.
 */
export async function updatePyqPaper(
  paperId: string,
  patch: Partial<PyqPaperInput>,
  targetDb: StudyArcDatabase = db
): Promise<PyqPaperRecord> {
  return targetDb.transaction("rw", [targetDb.pyqPapers, targetDb.questions], async () => {
    const existing = await targetDb.pyqPapers.get(paperId);
    if (!existing) {
      throw new Error("PYQ paper not found.");
    }

    const nextSubjectId = patch.subjectId ?? existing.subjectId;
    const nextYear = patch.year ?? existing.year;
    const nextAcademicYear = patch.academicYear ?? existing.academicYear;
    const nextPaperSet = patch.paperSet ?? existing.paperSet;
    const nextTitle = patch.title ?? existing.title;
    const nextSourceUrl =
      patch.sourceUrl !== undefined ? patch.sourceUrl : existing.sourceUrl;
    const nextSchemeUrl =
      patch.officialMarkingSchemeUrl !== undefined
        ? patch.officialMarkingSchemeUrl
        : existing.officialMarkingSchemeUrl;

    validatePyqPaperFields({
      subjectId: nextSubjectId,
      year: nextYear,
      academicYear: nextAcademicYear,
      paperSet: nextPaperSet,
      title: nextTitle,
      sourceUrl: nextSourceUrl,
      officialMarkingSchemeUrl: nextSchemeUrl,
    });

    const safeTotalMarks =
      patch.totalMarks !== undefined
        ? typeof patch.totalMarks === "number" && Number.isFinite(patch.totalMarks) && patch.totalMarks > 0
          ? Math.min(200, Math.round(patch.totalMarks))
          : undefined
        : existing.totalMarks;
    const safeDuration =
      patch.durationMinutes !== undefined
        ? typeof patch.durationMinutes === "number" &&
          Number.isFinite(patch.durationMinutes) &&
          patch.durationMinutes > 0
          ? Math.min(360, Math.round(patch.durationMinutes))
          : undefined
        : existing.durationMinutes;

    const updated: PyqPaperRecord = {
      ...existing,
      subjectId: nextSubjectId,
      year: Math.round(nextYear),
      academicYear: nextAcademicYear.trim(),
      paperSet: nextPaperSet.trim(),
      paperCode:
        patch.paperCode !== undefined
          ? patch.paperCode.trim() || undefined
          : existing.paperCode,
      title: nextTitle.trim(),
      totalMarks: safeTotalMarks,
      durationMinutes: safeDuration,
      sourceUrl: normalizeOptionalUrl(nextSourceUrl),
      officialMarkingSchemeUrl: normalizeOptionalUrl(nextSchemeUrl),
      sourceNote:
        patch.sourceNote !== undefined
          ? patch.sourceNote.trim() || "User-entered paper record (unverified)"
          : existing.sourceNote,
      // Editing user metadata must never promote a paper to official_verified.
      verificationStatus: "user_entered",
      verifiedAt: undefined,
      updatedAt: new Date().toISOString(),
    };

    await targetDb.pyqPapers.put(updated);
    return updated;
  });
}

/**
 * Deletes a PYQ paper header while safely unlinking its questions.
 * Historical questions, attempts, assessments, results, and XP are preserved.
 */
export async function deletePyqPaper(
  paperId: string,
  targetDb: StudyArcDatabase = db
): Promise<{ unlinkedQuestions: number }> {
  let unlinkedQuestions = 0;
  await targetDb.transaction(
    "rw",
    [targetDb.pyqPapers, targetDb.questions],
    async () => {
      await targetDb.pyqPapers.delete(paperId);
      const linked = await targetDb.questions
        .filter((q) => q.pyqPaperId === paperId)
        .toArray();
      if (linked.length > 0) {
        const now = new Date().toISOString();
        await targetDb.questions.bulkPut(
          linked.map((q) => ({
            ...q,
            pyqPaperId: undefined,
            updatedAt: now,
          }))
        );
        unlinkedQuestions = linked.length;
      }
    }
  );
  return { unlinkedQuestions };
}

/**
 * Adds a user-entered PYQ question (optionally linked to a paper).
 * Preserves exact marks (1–10) and leaves optional marking schemes / explanations
 * blank when unavailable instead of fabricating text.
 */
export async function createPyqQuestion(
  input: PyqQuestionInput,
  targetDb: StudyArcDatabase = db
): Promise<QuestionRecord> {
  if (!input.prompt.trim()) {
    throw new Error("Question prompt is required.");
  }
  if (!input.correctAnswerText.trim()) {
    throw new Error("Answer reference is required.");
  }
  const safeSourceUrl = normalizeOptionalUrl(input.sourceUrl);

  return targetDb.transaction(
    "rw",
    [targetDb.pyqPapers, targetDb.questions],
    async () => {
      const linkedPaper = input.pyqPaperId
        ? await targetDb.pyqPapers.get(input.pyqPaperId)
        : undefined;
      if (input.pyqPaperId && !linkedPaper) {
        throw new Error("Selected PYQ paper could not be found.");
      }

      const now = new Date().toISOString();
      const effectiveSubject = linkedPaper?.subjectId ?? input.subjectId;
      const effectiveYear = linkedPaper?.year ?? input.pyqYear;
      const effectiveSet = linkedPaper?.paperSet ?? input.pyqSetLabel?.trim() ?? undefined;
      const effectiveCode = linkedPaper?.paperCode ?? input.pyqPaperCode?.trim() ?? undefined;
      const effectiveLabel =
        input.pyqYearLabel?.trim() ||
        (effectiveYear
          ? `CBSE ${effectiveYear}${effectiveSet ? ` ${effectiveSet}` : ""}`
          : undefined);

      const cleanedOptions =
        Array.isArray(input.options) && input.options.filter((o) => o.trim()).length >= 2
          ? input.options.map((o) => o.trim()).filter(Boolean)
          : undefined;
      const cleanedScheme = Array.isArray(input.markingScheme)
        ? input.markingScheme.map((s) => s.trim()).filter(Boolean)
        : [];
      const cleanedTags = Array.isArray(input.conceptTags)
        ? input.conceptTags.map((t) => t.trim()).filter(Boolean)
        : [];

      const raw: QuestionRecord = {
        id: nextUniqueTxId("q-pyq"),
        subjectId: effectiveSubject,
        chapterId: input.chapterId,
        chapterTitle: input.chapterTitle,
        topic: input.topic.trim() || input.chapterTitle,
        category: input.category,
        difficulty: input.difficulty,
        marks: Math.max(1, Math.min(10, Math.round(input.marks || 1))),
        prompt: input.prompt.trim(),
        options: cleanedOptions,
        correctOptionIndex:
          cleanedOptions && typeof input.correctOptionIndex === "number"
            ? Math.max(0, Math.min(cleanedOptions.length - 1, input.correctOptionIndex))
            : undefined,
        correctAnswerText: input.correctAnswerText.trim(),
        // Preserve empty array/string when reliable guidance is not available.
        markingScheme: cleanedScheme,
        explanation: input.explanation?.trim() ?? "",
        conceptTags: cleanedTags.length > 0 ? cleanedTags : [input.topic.trim() || input.chapterTitle],
        sourceType: "verified_pyq",
        sourceNote:
          input.sourceNote?.trim() ||
          "User-entered CBSE PYQ (awaiting official verification)",
        pyqPaperId: linkedPaper?.id,
        pyqYearLabel: effectiveLabel,
        pyqYear: effectiveYear,
        pyqSetLabel: effectiveSet,
        pyqPaperCode: effectiveCode,
        sourceUrl: safeSourceUrl ?? linkedPaper?.sourceUrl,
        academicYear: linkedPaper?.academicYear,
        sectionTag: input.sectionTag?.trim() || undefined,
        verificationStatus: "user_entered",
        verifiedAt: undefined,
        bookmarked: false,
        createdAt: now,
        updatedAt: now,
      };

      const sanitized = enforceQuestionProvenance(raw);
      await targetDb.questions.put(sanitized);
      return sanitized;
    }
  );
}

/**
 * Edits a user-owned PYQ question safely.
 * Hard-blocks promoting any AI-generated question into a PYQ or linking it to a paper.
 */
export async function updatePyqQuestion(
  questionId: string,
  patch: Partial<PyqQuestionInput>,
  targetDb: StudyArcDatabase = db
): Promise<QuestionRecord> {
  return targetDb.transaction(
    "rw",
    [targetDb.pyqPapers, targetDb.questions],
    async () => {
      const existing = await targetDb.questions.get(questionId);
      if (!existing) {
        throw new Error("Question not found.");
      }
      if (existing.sourceType === "ai_generated") {
        throw new Error(
          "AI-generated questions cannot be converted into PYQs or attached to PYQ papers."
        );
      }

      const nextPaperId =
        patch.pyqPaperId !== undefined ? patch.pyqPaperId : existing.pyqPaperId;
      const linkedPaper = nextPaperId
        ? await targetDb.pyqPapers.get(nextPaperId)
        : undefined;
      if (nextPaperId && !linkedPaper) {
        throw new Error("Selected PYQ paper could not be found.");
      }

      const safeSourceUrl =
        patch.sourceUrl !== undefined
          ? normalizeOptionalUrl(patch.sourceUrl)
          : existing.sourceUrl;

      const cleanedOptions =
        patch.options !== undefined
          ? patch.options.map((o) => o.trim()).filter(Boolean)
          : existing.options;
      const finalOptions =
        cleanedOptions && cleanedOptions.length >= 2 ? cleanedOptions : undefined;

      const updatedRaw: QuestionRecord = {
        ...existing,
        subjectId: linkedPaper?.subjectId ?? patch.subjectId ?? existing.subjectId,
        chapterId: patch.chapterId ?? existing.chapterId,
        chapterTitle: patch.chapterTitle ?? existing.chapterTitle,
        topic:
          patch.topic !== undefined
            ? patch.topic.trim() || existing.chapterTitle
            : existing.topic,
        category: patch.category ?? existing.category,
        difficulty: patch.difficulty ?? existing.difficulty,
        marks:
          patch.marks !== undefined
            ? Math.max(1, Math.min(10, Math.round(patch.marks || 1)))
            : existing.marks,
        prompt:
          patch.prompt !== undefined ? patch.prompt.trim() : existing.prompt,
        options: finalOptions,
        correctOptionIndex: finalOptions
          ? Math.max(
              0,
              Math.min(
                finalOptions.length - 1,
                patch.correctOptionIndex ?? existing.correctOptionIndex ?? 0
              )
            )
          : undefined,
        correctAnswerText:
          patch.correctAnswerText !== undefined
            ? patch.correctAnswerText.trim()
            : existing.correctAnswerText,
        markingScheme:
          patch.markingScheme !== undefined
            ? patch.markingScheme.map((s) => s.trim()).filter(Boolean)
            : existing.markingScheme,
        explanation:
          patch.explanation !== undefined
            ? patch.explanation.trim()
            : existing.explanation,
        conceptTags:
          patch.conceptTags !== undefined
            ? patch.conceptTags.map((t) => t.trim()).filter(Boolean)
            : existing.conceptTags,
        pyqPaperId: linkedPaper?.id ?? undefined,
        pyqYear:
          patch.pyqYear !== undefined
            ? patch.pyqYear
            : linkedPaper?.year ?? existing.pyqYear,
        pyqSetLabel:
          patch.pyqSetLabel !== undefined
            ? patch.pyqSetLabel.trim() || undefined
            : linkedPaper?.paperSet ?? existing.pyqSetLabel,
        pyqPaperCode:
          patch.pyqPaperCode !== undefined
            ? patch.pyqPaperCode.trim() || undefined
            : linkedPaper?.paperCode ?? existing.pyqPaperCode,
        pyqYearLabel:
          patch.pyqYearLabel !== undefined
            ? patch.pyqYearLabel.trim() || undefined
            : existing.pyqYearLabel,
        sourceUrl: safeSourceUrl,
        sourceNote:
          patch.sourceNote !== undefined
            ? patch.sourceNote.trim() || existing.sourceNote
            : existing.sourceNote,
        sectionTag:
          patch.sectionTag !== undefined
            ? patch.sectionTag.trim() || undefined
            : existing.sectionTag,
        // Editing a question never self-promotes to official_verified.
        verificationStatus:
          existing.sourceType === "verified_pyq" ? "user_entered" : existing.verificationStatus,
        verifiedAt: existing.sourceType === "verified_pyq" ? undefined : existing.verifiedAt,
        updatedAt: new Date().toISOString(),
      };

      if (!updatedRaw.prompt) throw new Error("Question prompt is required.");
      if (!updatedRaw.correctAnswerText) {
        throw new Error("Answer reference is required.");
      }

      const sanitized = enforceQuestionProvenance(updatedRaw, existing);
      await targetDb.questions.put(sanitized);
      return sanitized;
    }
  );
}

/**
 * Deletes a user-entered PYQ/manual question from the bank without affecting
 * historical attempts, assessments, results, or XP.
 */
export async function deletePyqQuestion(
  questionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.questions.delete(questionId);
}

export interface OfficialPyqDbSyncResult {
  papersAdded: number;
  papersUpdated: number;
  papersSkippedUserOwned: number;
  questionsAdded: number;
  questionsUpdated: number;
  questionsSkippedUserOrAi: number;
}

/**
 * Safely and idempotently imports an official CBSE PYQ catalogue into Dexie v8.
 * - Preserves all user-created papers, notes, manual questions, AI questions, bookmarks, attempts, results, and XP.
 * - Never deletes historical official papers if a source URL becomes unavailable.
 * - Skips rewriting unchanged official papers when fingerprints & timestamps match.
 */
export async function syncOfficialPyqCatalogueToDb(
  catalogue: OfficialPyqCatalogue,
  targetDb: StudyArcDatabase = db
): Promise<OfficialPyqDbSyncResult> {
  const result: OfficialPyqDbSyncResult = {
    papersAdded: 0,
    papersUpdated: 0,
    papersSkippedUserOwned: 0,
    questionsAdded: 0,
    questionsUpdated: 0,
    questionsSkippedUserOrAi: 0,
  };

  if (!catalogue || catalogue.schema !== "study-arc-cbse-pyq-catalogue") {
    throw new Error("Invalid official CBSE PYQ catalogue payload.");
  }

  await targetDb.transaction(
    "rw",
    [targetDb.pyqPapers, targetDb.questions],
    async () => {
      const existingPapers = await targetDb.pyqPapers.toArray();
      const existingPapersById = new Map(existingPapers.map((p) => [p.id, p]));
      const papersToPut: PyqPaperRecord[] = [];

      for (const incoming of catalogue.papers) {
        const existing = existingPapersById.get(incoming.id);
        if (existing) {
          // Never overwrite user-created records.
          if (existing.managedBy !== "official_cbse_sync") {
            result.papersSkippedUserOwned += 1;
            continue;
          }
          const unchanged =
            existing.fingerprint === incoming.fingerprint &&
            existing.ingestionStatus === incoming.ingestionStatus &&
            existing.verificationStatus === incoming.verificationStatus &&
            existing.officialMarkingSchemeUrl === incoming.officialMarkingSchemeUrl &&
            existing.extractedQuestionCount === incoming.extractedQuestionCount &&
            existing.extractedSetCount === incoming.extractedSetCount &&
            existing.discoveredPdfCount === incoming.discoveredPdfCount &&
            existing.extractionMethod === incoming.extractionMethod &&
            existing.reviewStatus === incoming.reviewStatus &&
            existing.isScannedDocument === incoming.isScannedDocument &&
            existing.isAvailable === incoming.isAvailable &&
            existing.extractionNote === incoming.extractionNote;
          if (unchanged) continue;

          papersToPut.push({
            ...incoming,
            createdAt: existing.createdAt,
            managedBy: "official_cbse_sync",
          });
          result.papersUpdated += 1;
        } else {
          papersToPut.push({
            ...incoming,
            managedBy: "official_cbse_sync",
          });
          result.papersAdded += 1;
        }
      }

      if (papersToPut.length > 0) {
        await targetDb.pyqPapers.bulkPut(papersToPut);
      }

      const existingQuestions = await targetDb.questions.toArray();
      const existingQuestionsById = new Map(existingQuestions.map((q) => [q.id, q]));
      const questionsToPut: QuestionRecord[] = [];

      for (const incomingQ of catalogue.extractedQuestions) {
        // Hard block: never allow AI-generated records into official sync stream.
        if (incomingQ.sourceType === "ai_generated") {
          result.questionsSkippedUserOrAi += 1;
          continue;
        }
        const existing = existingQuestionsById.get(incomingQ.id);
        if (existing) {
          if (
            existing.sourceType === "ai_generated" ||
            existing.managedBy !== "official_cbse_sync"
          ) {
            result.questionsSkippedUserOrAi += 1;
            continue;
          }
          const unchanged =
            existing.prompt === incomingQ.prompt &&
            existing.marks === incomingQ.marks &&
            existing.verificationStatus === incomingQ.verificationStatus &&
            existing.extractionMethod === incomingQ.extractionMethod &&
            existing.extractionConfidence === incomingQ.extractionConfidence &&
            existing.reviewStatus === incomingQ.reviewStatus &&
            existing.sourceDocumentName === incomingQ.sourceDocumentName &&
            existing.sourceUrl === incomingQ.sourceUrl;
          if (unchanged) continue;

          questionsToPut.push({
            ...incomingQ,
            // Preserve student's bookmark state & archived preference across syncs.
            bookmarked: existing.bookmarked,
            archived: existing.archived,
            createdAt: existing.createdAt,
            managedBy: "official_cbse_sync",
          });
          result.questionsUpdated += 1;
        } else {
          questionsToPut.push({
            ...incomingQ,
            managedBy: "official_cbse_sync",
          });
          result.questionsAdded += 1;
        }
      }

      if (questionsToPut.length > 0) {
        await targetDb.questions.bulkPut(questionsToPut);
      }
    }
  );

  return result;
}

export async function upsertSingleOfficialPaperToDb(
  paper: PyqPaperRecord,
  questions: QuestionRecord[],
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [targetDb.pyqPapers, targetDb.questions],
    async () => {
      const existingPaper = await targetDb.pyqPapers.get(paper.id);
      if (existingPaper && existingPaper.managedBy !== "official_cbse_sync") {
        return;
      }
      await targetDb.pyqPapers.put({
        ...paper,
        createdAt: existingPaper?.createdAt ?? paper.createdAt,
        managedBy: "official_cbse_sync",
      });

      if (questions.length > 0) {
        const toPut: QuestionRecord[] = [];
        for (const q of questions) {
          if (q.sourceType === "ai_generated") continue;
          const existingQ = await targetDb.questions.get(q.id);
          if (
            existingQ &&
            (existingQ.sourceType === "ai_generated" ||
              existingQ.managedBy !== "official_cbse_sync")
          ) {
            continue;
          }
          toPut.push({
            ...q,
            bookmarked: existingQ?.bookmarked ?? false,
            archived: existingQ?.archived,
            createdAt: existingQ?.createdAt ?? q.createdAt,
            managedBy: "official_cbse_sync",
          });
        }
        if (toPut.length > 0) {
          await targetDb.questions.bulkPut(toPut);
        }
      }
    }
  );
}
