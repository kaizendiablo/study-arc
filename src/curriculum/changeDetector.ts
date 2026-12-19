import type {
  ChapterRecord,
  CurriculumChangeItem,
  CurriculumChangeReport,
  CurriculumManifest,
  ExtractedChapterSpec,
  ExtractedSubjectSyllabus,
  SubjectId,
} from "../types";
import { SUBJECT_CODE_BY_ID, isAuthoritativeCbseUrl } from "./sourceRegistry.ts";

function normalizeTokenSet(str: string): Set<string> {
  return new Set(
    str
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3 && !["and", "the", "for", "with", "unit", "chapter"].includes(t))
  );
}

function jaccardSimilarity(a: string, b: string): number {
  const sa = normalizeTokenSet(a);
  const sb = normalizeTokenSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const t of sa) {
    if (sb.has(t)) inter += 1;
  }
  return inter / (sa.size + sb.size - inter);
}

function normalizeTextForDiff(val: string): string {
  return val
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s.,:;()-]/g, "")
    .trim();
}

function buildDeterministicChangeId(parts: string[]): string {
  const raw = parts.join("::");
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `chg-${(hash >>> 0).toString(36)}`;
}

/**
 * Compares an incoming verified CurriculumManifest against either a previous manifest
 * or current local ChapterRecords, producing a structured Change Report with
 * Category A (verified auto-applicable), Category B (ambiguous / approval required),
 * and Category C (unverified / rejected) classification.
 */
export function detectCurriculumChanges(params: {
  previousManifest?: CurriculumManifest | null;
  localChapters?: ChapterRecord[];
  localAcademicYear?: string;
  incomingManifest: CurriculumManifest;
}): CurriculumChangeReport {
  const now = new Date().toISOString();
  const changes: CurriculumChangeItem[] = [];
  const warnings: string[] = [];

  const prevYear =
    params.previousManifest?.academicYear ?? params.localAcademicYear ?? null;
  if (prevYear && prevYear !== params.incomingManifest.academicYear) {
    changes.push({
      id: buildDeterministicChangeId(["year", prevYear, params.incomingManifest.academicYear]),
      subjectId: "all",
      subjectCode: "ALL",
      changeType: "academic_year_changed",
      category: "A",
      status: "verified",
      affectedChapterTitle: "Academic Session Transition",
      oldValue: prevYear,
      newValue: params.incomingManifest.academicYear,
      sourceUrl: params.incomingManifest.sourcePortalUrl,
      sourceDocumentName: "CBSE Curriculum Portal",
      sourceDocumentHash: params.incomingManifest.checksum,
      pageReference: "Portal index",
      confidenceLevel: 0.98,
      confidenceLabel: "High",
      explanation: `Official CBSE curriculum academic year transitioned from ${prevYear} to ${params.incomingManifest.academicYear}.`,
      detectedAt: now,
    });
  }

  const subjectIds = Object.keys(params.incomingManifest.subjects) as SubjectId[];

  for (const subjectId of subjectIds) {
    const incomingSubj: ExtractedSubjectSyllabus | undefined =
      params.incomingManifest.subjects[subjectId];
    if (!incomingSubj) continue;

    // CATEGORY C Guard: Never apply anything whose source URL isn't an official CBSE domain
    if (!isAuthoritativeCbseUrl(incomingSubj.sourceUrl)) {
      changes.push({
        id: buildDeterministicChangeId(["unverified-host", subjectId, incomingSubj.sourceUrl]),
        subjectId,
        subjectCode: SUBJECT_CODE_BY_ID[subjectId],
        changeType: "manual_review_required",
        category: "C",
        status: "rejected",
        affectedChapterTitle: `${incomingSubj.subjectName} — Unverified Source Blocked`,
        oldValue: "Official CBSE registry",
        newValue: incomingSubj.sourceUrl,
        sourceUrl: incomingSubj.sourceUrl,
        sourceDocumentName: "Non-CBSE URL",
        sourceDocumentHash: incomingSubj.documentHash,
        pageReference: "N/A",
        confidenceLevel: 0,
        confidenceLabel: "Low",
        explanation:
          "Source URL does not belong to an authoritative CBSE domain (cbseacademic.nic.in / cbse.gov.in). Blocked by Category C verification policy.",
        detectedAt: now,
      });
      continue;
    }

    // If extraction had reliability warnings, mark Category B (awaiting_approval) instead of blind sync
    if (!incomingSubj.extractionReliable) {
      const warnMsg =
        incomingSubj.extractionWarnings.join(" ") ||
        "Document layout could not be reliably verified.";
      warnings.push(`${incomingSubj.subjectName}: ${warnMsg}`);
      changes.push({
        id: buildDeterministicChangeId([
          "unreliable-extract",
          subjectId,
          incomingSubj.documentHash,
        ]),
        subjectId,
        subjectCode: incomingSubj.subjectCode,
        changeType: "manual_review_required",
        category: "B",
        status: "awaiting_approval",
        affectedChapterTitle: `${incomingSubj.subjectName} — Manual Review Recommended`,
        oldValue: "Previous verified structure",
        newValue: warnMsg,
        sourceUrl: incomingSubj.sourceUrl,
        sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
        sourceDocumentHash: incomingSubj.documentHash,
        pageReference: incomingSubj.chapters[0]?.pageReference ?? "p. 1",
        confidenceLevel: 0.45,
        confidenceLabel: "Low",
        explanation: warnMsg,
        detectedAt: now,
      });
    }

    // Build baseline chapter list from either previous manifest or active non-placeholder local chapters
    const prevManifestSubj = params.previousManifest?.subjects[subjectId];
    const baselineChapters: Array<{
      key: string;
      title: string;
      topicsText: string;
      weightage: number | null;
      practicalText: string;
    }> = [];

    if (prevManifestSubj) {
      for (const ch of prevManifestSubj.chapters) {
        baselineChapters.push({
          key: ch.canonicalKey,
          title: ch.chapterTitle,
          topicsText: ch.topics.map((t) => `${t.title} ${t.subtopics.join(" ")}`).join(" | "),
          weightage: ch.officialWeightage,
          practicalText: ch.practicalRequirements.join(" | "),
        });
      }
    } else if (params.localChapters) {
      for (const ch of params.localChapters) {
        if (ch.subjectId !== subjectId || ch.isPlaceholder || ch.archived) continue;
        const storedSubtopics = ch.subtopics ?? [];
        baselineChapters.push({
          key: ch.canonicalKey || ch.id,
          title: ch.title,
          topicsText:
            storedSubtopics.length > 0
              ? [...ch.keyTopics, ...storedSubtopics].join(" | ")
              : ch.keyTopics.join(" | "),
          weightage: ch.weightageVerified ? ch.marksWeight : null,
          practicalText: (ch.practicalRequirements ?? []).join(" | "),
        });
      }
    }

    const unmatchedOld = [...baselineChapters];
    const matchedOldKeys = new Set<string>();
    const unmatchedNew: ExtractedChapterSpec[] = [];

    for (const newCh of incomingSubj.chapters) {
      // Exact key or normalized title match
      const exactIdx = unmatchedOld.findIndex(
        (old) =>
          !matchedOldKeys.has(old.key) &&
          (old.key === newCh.canonicalKey ||
            normalizeTextForDiff(old.title) === normalizeTextForDiff(newCh.chapterTitle))
      );

      if (exactIdx >= 0) {
        const old = unmatchedOld[exactIdx];
        matchedOldKeys.add(old.key);

        const oldTopicsNorm = normalizeTextForDiff(old.topicsText);
        const newSubtopicsForBaseline = prevManifestSubj
          ? newCh.topics.flatMap((t) => t.subtopics)
          : newCh.topics.flatMap((t) => t.subtopics).slice(0, 30);
        const newTopicsRaw =
          !prevManifestSubj && newSubtopicsForBaseline.length > 0 && !params.localChapters?.find((c) => (c.canonicalKey || c.id) === old.key)?.subtopics?.length
            ? newCh.topics.map((t) => t.title).join(" | ")
            : [...newCh.topics.map((t) => t.title), ...newSubtopicsForBaseline].join(" | ");
        const newTopicsNorm = normalizeTextForDiff(newTopicsRaw);

        // Only report topic change when meaningful semantic words differ (> 15% difference), ignoring minor formatting
        if (
          oldTopicsNorm &&
          newTopicsNorm &&
          oldTopicsNorm !== newTopicsNorm &&
          jaccardSimilarity(oldTopicsNorm, newTopicsNorm) < 0.85
        ) {
          changes.push({
            id: buildDeterministicChangeId([
              "topics",
              subjectId,
              newCh.canonicalKey,
              incomingSubj.documentHash,
            ]),
            subjectId,
            subjectCode: incomingSubj.subjectCode,
            changeType: "topics_changed",
            category: incomingSubj.extractionReliable ? "A" : "B",
            status: incomingSubj.extractionReliable ? "verified" : "awaiting_approval",
            affectedChapterKey: newCh.canonicalKey,
            affectedChapterTitle: newCh.chapterTitle,
            oldValue: old.topicsText.slice(0, 220),
            newValue: newTopicsRaw.slice(0, 220),
            sourceUrl: incomingSubj.sourceUrl,
            sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
            sourceDocumentHash: incomingSubj.documentHash,
            pageReference: newCh.pageReference,
            confidenceLevel: incomingSubj.extractionReliable ? 0.9 : 0.6,
            confidenceLabel: incomingSubj.extractionReliable ? "High" : "Medium",
            explanation: `Updated official topic scope for "${newCh.chapterTitle}".`,
            proposedChapter: newCh,
            detectedAt: now,
          });
        }

        if (
          old.weightage !== null &&
          newCh.officialWeightage !== null &&
          old.weightage !== newCh.officialWeightage
        ) {
          changes.push({
            id: buildDeterministicChangeId([
              "weightage",
              subjectId,
              newCh.canonicalKey,
              String(newCh.officialWeightage),
            ]),
            subjectId,
            subjectCode: incomingSubj.subjectCode,
            changeType: "weightage_changed",
            category: incomingSubj.extractionReliable ? "A" : "B",
            status: incomingSubj.extractionReliable ? "verified" : "awaiting_approval",
            affectedChapterKey: newCh.canonicalKey,
            affectedChapterTitle: newCh.chapterTitle,
            oldValue: `${old.weightage} marks`,
            newValue: `${newCh.officialWeightage} marks`,
            sourceUrl: incomingSubj.sourceUrl,
            sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
            sourceDocumentHash: incomingSubj.documentHash,
            pageReference: newCh.pageReference,
            confidenceLevel: 0.94,
            confidenceLabel: "High",
            explanation: `Official CBSE marks weightage changed from ${old.weightage} to ${newCh.officialWeightage}.`,
            proposedChapter: newCh,
            detectedAt: now,
          });
        }
      } else {
        unmatchedNew.push(newCh);
      }
    }

    const remainingOld = unmatchedOld.filter((o) => !matchedOldKeys.has(o.key));

    // Check for potential renames via token similarity before marking removed/new
    const stillUnmatchedNew: ExtractedChapterSpec[] = [];
    for (const newCh of unmatchedNew) {
      let bestOldIdx = -1;
      let bestSim = 0;
      for (let i = 0; i < remainingOld.length; i++) {
        const sim = jaccardSimilarity(remainingOld[i].title, newCh.chapterTitle);
        if (sim > bestSim) {
          bestSim = sim;
          bestOldIdx = i;
        }
      }

      if (bestOldIdx >= 0 && bestSim >= 0.42) {
        const matchedOld = remainingOld.splice(bestOldIdx, 1)[0];
        // Ambiguous rename -> Category B awaiting approval
        changes.push({
          id: buildDeterministicChangeId([
            "rename",
            subjectId,
            matchedOld.key,
            newCh.canonicalKey,
          ]),
          subjectId,
          subjectCode: incomingSubj.subjectCode,
          changeType: "renamed_chapter",
          category: "B",
          status: "awaiting_approval",
          affectedChapterKey: matchedOld.key,
          affectedChapterTitle: matchedOld.title,
          oldValue: matchedOld.title,
          newValue: newCh.chapterTitle,
          renameTargetTitle: newCh.chapterTitle,
          sourceUrl: incomingSubj.sourceUrl,
          sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
          sourceDocumentHash: incomingSubj.documentHash,
          pageReference: newCh.pageReference,
          confidenceLevel: Number(bestSim.toFixed(2)),
          confidenceLabel: bestSim >= 0.7 ? "High" : "Medium",
          explanation: `Possible chapter rename or restructuring detected ("${matchedOld.title}" → "${newCh.chapterTitle}"). Approve to remap existing chapter history cleanly.`,
          proposedChapter: newCh,
          detectedAt: now,
        });
      } else {
        stillUnmatchedNew.push(newCh);
      }
    }

    // Remaining unmatched new chapters -> Category A if extraction is reliable, else Category B
    for (const newCh of stillUnmatchedNew) {
      const cat = incomingSubj.extractionReliable ? "A" : "B";
      changes.push({
        id: buildDeterministicChangeId([
          "new-chapter",
          subjectId,
          newCh.canonicalKey,
          incomingSubj.documentHash,
        ]),
        subjectId,
        subjectCode: incomingSubj.subjectCode,
        changeType: "new_chapter",
        category: cat,
        status: cat === "A" ? "verified" : "awaiting_approval",
        affectedChapterKey: newCh.canonicalKey,
        affectedChapterTitle: newCh.chapterTitle,
        oldValue:
          baselineChapters.length === 0 ? "Placeholder / empty syllabus" : "Not present",
        newValue: `${newCh.unitCode}: ${newCh.chapterTitle}`,
        sourceUrl: incomingSubj.sourceUrl,
        sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
        sourceDocumentHash: incomingSubj.documentHash,
        pageReference: newCh.pageReference,
        confidenceLevel: incomingSubj.extractionReliable ? 0.96 : 0.55,
        confidenceLabel: incomingSubj.extractionReliable ? "High" : "Medium",
        explanation:
          baselineChapters.length === 0
            ? `Verified official CBSE ${incomingSubj.academicYear} chapter extracted from ${incomingSubj.subjectName} PDF.`
            : `New official CBSE chapter added in ${incomingSubj.subjectName}.`,
        proposedChapter: newCh,
        detectedAt: now,
      });
    }

    // Remaining unmatched old chapters -> Removed chapters (ALWAYS Category B requiring approval so progress isn't silently archived)
    for (const oldCh of remainingOld) {
      changes.push({
        id: buildDeterministicChangeId([
          "removed-chapter",
          subjectId,
          oldCh.key,
          incomingSubj.documentHash,
        ]),
        subjectId,
        subjectCode: incomingSubj.subjectCode,
        changeType: "removed_chapter",
        category: "B",
        status: "awaiting_approval",
        affectedChapterKey: oldCh.key,
        affectedChapterTitle: oldCh.title,
        oldValue: oldCh.title,
        newValue: "Absent in latest official CBSE document (Archive recommended)",
        sourceUrl: incomingSubj.sourceUrl,
        sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
        sourceDocumentHash: incomingSubj.documentHash,
        pageReference: "Full document scan",
        confidenceLevel: 0.78,
        confidenceLabel: "Medium",
        explanation: `"${oldCh.title}" was not found in the newly extracted CBSE ${incomingSubj.academicYear} document. Approving will safely archive it while preserving your XP, focus sessions, and mistakes.`,
        detectedAt: now,
      });
    }

    // Practical changes vs previous manifest
    if (
      prevManifestSubj &&
      normalizeTextForDiff(prevManifestSubj.practicalSummary.join(" ")) !==
        normalizeTextForDiff(incomingSubj.practicalSummary.join(" "))
    ) {
      changes.push({
        id: buildDeterministicChangeId([
          "practical",
          subjectId,
          incomingSubj.documentHash,
        ]),
        subjectId,
        subjectCode: incomingSubj.subjectCode,
        changeType: "practical_changed",
        category: "A",
        status: "verified",
        affectedChapterTitle: `${incomingSubj.subjectName} Practical / Assessment Scheme`,
        oldValue: prevManifestSubj.practicalSummary.slice(0, 3).join("; ") || "Previous",
        newValue: incomingSubj.practicalSummary.slice(0, 3).join("; ") || "Updated",
        sourceUrl: incomingSubj.sourceUrl,
        sourceDocumentName: `${incomingSubj.subjectName} Official PDF`,
        sourceDocumentHash: incomingSubj.documentHash,
        pageReference: incomingSubj.chapters[0]?.pageReference ?? "Practical section",
        confidenceLevel: 0.88,
        confidenceLabel: "High",
        explanation: `Updated official CBSE practical/internal evaluation structure for ${incomingSubj.subjectName}.`,
        detectedAt: now,
      });
    }
  }

  const verifiedCount = changes.filter((c) => c.category === "A").length;
  const approvalCount = changes.filter((c) => c.category === "B").length;

  return {
    reportId: buildDeterministicChangeId([
      params.previousManifest?.manifestVersion ?? "init",
      params.incomingManifest.manifestVersion,
      String(changes.length),
    ]),
    previousVersion: params.previousManifest?.manifestVersion ?? null,
    newVersion: params.incomingManifest.manifestVersion,
    academicYear: params.incomingManifest.academicYear,
    generatedAt: now,
    summary:
      changes.length === 0
        ? "No structural curriculum changes detected compared with the last verified version."
        : `${changes.length} curriculum change(s) detected: ${verifiedCount} Category A verified, ${approvalCount} Category B awaiting approval.`,
    changes,
    warnings,
  };
}
