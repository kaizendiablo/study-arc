import crypto from "node:crypto";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type {
  CurriculumManifest,
  ExtractedSubjectSyllabus,
  OfficialSourceEntry,
  SourceFetchState,
  SubjectId,
} from "../types";
import {
  CBSE_CIRCULARS_PORTAL,
  CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27,
  OFFICIAL_CBSE_SOURCE_REGISTRY,
  discoverSubjectUrlsFromPortalHtml,
  isAuthoritativeCbseUrl,
} from "./sourceRegistry.ts";
import {
  type ExtractedPdfPage,
  extractSubjectSyllabusFromPages,
} from "./cbseParser.ts";
import { detectCurriculumChanges } from "./changeDetector.ts";

export function sha256Hex(data: Buffer | Uint8Array | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Reconstructs clean reading lines per PDF page using vertical Y coordinates.
 */
export async function extractPdfPagesFromBuffer(
  buffer: Uint8Array
): Promise<ExtractedPdfPage[]> {
  const loadingTask = getDocument({
    data: new Uint8Array(buffer),
    verbosity: 0,
  });
  const doc = await loadingTask.promise;

  try {
    const pages: ExtractedPdfPage[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const lines: string[] = [];
      let currentY: number | null = null;
      let currentLine = "";

      for (const rawItem of content.items) {
        const item = rawItem as { str?: string; transform?: number[] };
        if (typeof item.str !== "string") continue;
        const y = Array.isArray(item.transform) ? Math.round(item.transform[5] ?? 0) : 0;
        if (currentY !== null && Math.abs(y - currentY) > 3) {
          if (currentLine.trim()) lines.push(currentLine.trim());
          currentLine = item.str;
        } else {
          currentLine += (currentLine && item.str ? " " : "") + item.str;
        }
        currentY = y;
      }
      if (currentLine.trim()) lines.push(currentLine.trim());

      pages.push({
        pageNumber: p,
        text: lines.join("\n"),
      });
    }

    return pages;
  } finally {
    if (typeof loadingTask.destroy === "function") {
      await loadingTask.destroy();
    }
  }
}

export async function fetchWithConditionalHeaders(
  url: string,
  prevState?: Pick<SourceFetchState, "etag" | "lastModified">
): Promise<{
  status: number;
  notModified: boolean;
  etag?: string;
  lastModified?: string;
  buffer?: Uint8Array;
  sha256?: string;
  errorMessage?: string;
}> {
  if (!isAuthoritativeCbseUrl(url)) {
    return {
      status: 403,
      notModified: false,
      errorMessage: "Blocked non-CBSE URL by Category C official source policy.",
    };
  }

  const headers: Record<string, string> = {
    "User-Agent": "StudyArc-CBSE-Monitor/1.0 (+https://cbseacademic.nic.in)",
  };
  if (prevState?.etag) headers["If-None-Match"] = prevState.etag;
  if (prevState?.lastModified) headers["If-Modified-Since"] = prevState.lastModified;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timer);

    const etag = res.headers.get("etag") ?? undefined;
    const lastModified = res.headers.get("last-modified") ?? undefined;

    if (res.status === 304) {
      return { status: 304, notModified: true, etag, lastModified };
    }
    if (!res.ok) {
      return {
        status: res.status,
        notModified: false,
        etag,
        lastModified,
        errorMessage: `HTTP ${res.status} ${res.statusText}`,
      };
    }

    const ab = await res.arrayBuffer();
    const buffer = new Uint8Array(ab);
    return {
      status: res.status,
      notModified: false,
      etag,
      lastModified,
      buffer,
      sha256: sha256Hex(buffer),
    };
  } catch (err) {
    return {
      status: 0,
      notModified: false,
      errorMessage: err instanceof Error ? err.message : "Network request failed",
    };
  }
}

/**
 * Full end-to-end official CBSE monitor & extractor run (used by GitHub Actions CLI & Server API).
 */
export async function runOfficialCbseMonitor(params?: {
  previousManifest?: CurriculumManifest | null;
  sources?: OfficialSourceEntry[];
  generator?: CurriculumManifest["generator"];
}): Promise<{
  manifest: CurriculumManifest;
  anyNetworkSuccess: boolean;
  failures: string[];
}> {
  const now = new Date().toISOString();
  const prevManifest = params?.previousManifest ?? null;
  const registry = params?.sources ?? OFFICIAL_CBSE_SOURCE_REGISTRY;
  const prevSourcesById = new Map(
    (prevManifest?.sources ?? []).map((s) => [s.sourceId, s])
  );

  // 1. Check primary CBSE Curriculum Portal to verify reachability & discover active PDF links
  const portalUrl = CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27;
  const portalResp = await fetchWithConditionalHeaders(portalUrl);
  let discoveredUrls: Partial<Record<SubjectId, string>> = {};
  const failures: string[] = [];
  let anyNetworkSuccess = false;

  if (portalResp.buffer) {
    anyNetworkSuccess = true;
    const html = Buffer.from(portalResp.buffer).toString("utf8");
    discoveredUrls = discoverSubjectUrlsFromPortalHtml(html, portalUrl);
  } else if (portalResp.errorMessage) {
    failures.push(`Portal ${portalUrl}: ${portalResp.errorMessage}`);
  }

  // 2. Also check circulars portal metadata
  const circularResp = await fetchWithConditionalHeaders(CBSE_CIRCULARS_PORTAL);
  if (circularResp.status >= 200 && circularResp.status < 400) {
    anyNetworkSuccess = true;
  }

  // 3. Process every registered official source cleanly
  const sourceStates: SourceFetchState[] = [];
  const extractedSubjects: Partial<Record<SubjectId, ExtractedSubjectSyllabus>> = {
    ...(prevManifest?.subjects ?? {}),
  };

  for (const entry of registry) {
    if (!entry.enabled) continue;
    const effectiveUrl =
      entry.subjectId &&
      entry.sourceType === "subject_syllabus_pdf" &&
      discoveredUrls[entry.subjectId]
        ? discoveredUrls[entry.subjectId]!
        : entry.url;

    const prevState = prevSourcesById.get(entry.id);

    // If portal already fetched above, record it directly
    if (entry.url === portalUrl && portalResp.buffer) {
      sourceStates.push({
        sourceId: entry.id,
        name: entry.name,
        url: effectiveUrl,
        sourceType: entry.sourceType,
        status: "verified",
        httpStatus: portalResp.status,
        etag: portalResp.etag,
        lastModified: portalResp.lastModified,
        sha256: portalResp.sha256,
        checkedAt: now,
        lastSuccessAt: now,
      });
      continue;
    }

    if (entry.url === CBSE_CIRCULARS_PORTAL && circularResp.buffer) {
      sourceStates.push({
        sourceId: entry.id,
        name: entry.name,
        url: effectiveUrl,
        sourceType: entry.sourceType,
        status:
          prevState?.sha256 === circularResp.sha256 ? "unchanged" : "verified",
        httpStatus: circularResp.status,
        etag: circularResp.etag,
        lastModified: circularResp.lastModified,
        sha256: circularResp.sha256,
        checkedAt: now,
        lastSuccessAt: now,
      });
      continue;
    }

    const fetchRes = await fetchWithConditionalHeaders(
      effectiveUrl,
      prevState?.sha256 &&
        (!entry.subjectId || Boolean(extractedSubjects[entry.subjectId]))
        ? prevState
        : undefined
    );

    if (fetchRes.notModified && prevState) {
      anyNetworkSuccess = true;
      sourceStates.push({
        ...prevState,
        status: "unchanged",
        httpStatus: 304,
        checkedAt: now,
        lastSuccessAt: now,
        errorMessage: undefined,
      });
      continue;
    }

    if (!fetchRes.buffer) {
      failures.push(`${entry.name}: ${fetchRes.errorMessage ?? "Fetch failed"}`);
      sourceStates.push({
        sourceId: entry.id,
        name: entry.name,
        url: effectiveUrl,
        sourceType: entry.sourceType,
        subjectId: entry.subjectId,
        subjectCode: entry.subjectCode,
        status: "failed",
        httpStatus: fetchRes.status,
        etag: prevState?.etag,
        lastModified: prevState?.lastModified,
        sha256: prevState?.sha256,
        checkedAt: now,
        lastSuccessAt: prevState?.lastSuccessAt,
        errorMessage: fetchRes.errorMessage ?? "Unable to retrieve official document",
      });
      continue;
    }

    anyNetworkSuccess = true;

    // For subject syllabus PDFs, extract PDF pages and normalize structured Class XII curriculum
    if (entry.sourceType === "subject_syllabus_pdf" && entry.subjectId) {
      const existingSubj = extractedSubjects[entry.subjectId];
      if (
        existingSubj &&
        prevState?.sha256 === fetchRes.sha256 &&
        existingSubj.documentHash === fetchRes.sha256
      ) {
        sourceStates.push({
          sourceId: entry.id,
          name: entry.name,
          url: effectiveUrl,
          sourceType: entry.sourceType,
          subjectId: entry.subjectId,
          subjectCode: entry.subjectCode,
          status: "unchanged",
          httpStatus: fetchRes.status,
          etag: fetchRes.etag,
          lastModified: fetchRes.lastModified,
          sha256: fetchRes.sha256,
          checkedAt: now,
          lastSuccessAt: now,
        });
        continue;
      }

      try {
        const pages = await extractPdfPagesFromBuffer(fetchRes.buffer);
        const parsed = extractSubjectSyllabusFromPages({
          subjectId: entry.subjectId,
          pages,
          sourceUrl: effectiveUrl,
          documentHash: fetchRes.sha256 ?? "",
          etag: fetchRes.etag,
          lastModified: fetchRes.lastModified,
          fallbackAcademicYear: entry.academicYear,
        });
        extractedSubjects[entry.subjectId] = parsed;
        sourceStates.push({
          sourceId: entry.id,
          name: entry.name,
          url: effectiveUrl,
          sourceType: entry.sourceType,
          subjectId: entry.subjectId,
          subjectCode: entry.subjectCode,
          status: parsed.extractionReliable ? "verified" : "unverified",
          httpStatus: fetchRes.status,
          etag: fetchRes.etag,
          lastModified: fetchRes.lastModified,
          sha256: fetchRes.sha256,
          pageCount: pages.length,
          checkedAt: now,
          lastSuccessAt: now,
          errorMessage:
            parsed.extractionWarnings.length > 0
              ? parsed.extractionWarnings.join(" ")
              : undefined,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "PDF parse failed";
        failures.push(`${entry.name}: ${errMsg}`);
        sourceStates.push({
          sourceId: entry.id,
          name: entry.name,
          url: effectiveUrl,
          sourceType: entry.sourceType,
          subjectId: entry.subjectId,
          subjectCode: entry.subjectCode,
          status: "failed",
          httpStatus: fetchRes.status,
          etag: fetchRes.etag,
          lastModified: fetchRes.lastModified,
          sha256: fetchRes.sha256,
          checkedAt: now,
          lastSuccessAt: prevState?.lastSuccessAt,
          errorMessage: `PDF text extraction error: ${errMsg}`,
        });
      }
    } else {
      // Non-subject-syllabus official resource (overview PDF, RM PDF, portal root)
      let pageCount: number | undefined;
      if (effectiveUrl.toLowerCase().endsWith(".pdf")) {
        try {
          const pages = await extractPdfPagesFromBuffer(fetchRes.buffer);
          pageCount = pages.length;
        } catch {
          // Non-fatal metadata extraction failure
        }
      }
      sourceStates.push({
        sourceId: entry.id,
        name: entry.name,
        url: effectiveUrl,
        sourceType: entry.sourceType,
        subjectId: entry.subjectId,
        subjectCode: entry.subjectCode,
        status: prevState?.sha256 === fetchRes.sha256 ? "unchanged" : "verified",
        httpStatus: fetchRes.status,
        etag: fetchRes.etag,
        lastModified: fetchRes.lastModified,
        sha256: fetchRes.sha256,
        pageCount,
        checkedAt: now,
        lastSuccessAt: now,
      });
    }
  }

  const resolvedYear =
    Object.values(extractedSubjects)[0]?.academicYear ??
    prevManifest?.academicYear ??
    "CBSE 2026–27";

  const contentChecksum = sha256Hex(
    JSON.stringify({ academicYear: resolvedYear, subjects: extractedSubjects })
  );

  const unchangedOverall =
    Boolean(prevManifest) && prevManifest?.checksum === contentChecksum;

  const manifestVersion = unchangedOverall && prevManifest
    ? prevManifest.manifestVersion
    : `${resolvedYear.replace(/[^\d-]+/g, "")}-${now.slice(0, 10)}-${contentChecksum.slice(0, 6)}`;

  const draftManifest: CurriculumManifest = {
    schema: "study-arc-cbse-manifest",
    manifestVersion,
    academicYear: resolvedYear,
    generatedAt: unchangedOverall && prevManifest ? prevManifest.generatedAt : now,
    sourcePortalUrl: portalUrl,
    generator: params?.generator ?? "server_sync",
    subjects: extractedSubjects,
    sources: sourceStates,
    checksum: contentChecksum,
  };

  const changeReport = detectCurriculumChanges({
    previousManifest: prevManifest,
    incomingManifest: draftManifest,
  });

  draftManifest.changeReport = changeReport;

  return {
    manifest: draftManifest,
    anyNetworkSuccess,
    failures,
  };
}
