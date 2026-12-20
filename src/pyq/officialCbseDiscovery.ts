import type {
  PyqCollectionType,
  PyqExamType,
  SubjectId,
} from "../types";
import { isAuthoritativeCbseUrl, resolveCbseUrl } from "../curriculum/sourceRegistry.ts";

export const CBSE_PYQ_PORTAL_URL =
  "https://www.cbse.gov.in/cbsenew/question-paper.html";
export const CBSE_MARKING_SCHEME_PORTAL_URL =
  "https://www.cbse.gov.in/cbsenew/marking-scheme.html";

export const CBSE_ACADEMIC_SQP_PORTALS: Array<{
  year: number;
  academicYear: string;
  url: string;
}> = [
  {
    year: 2026,
    academicYear: "2025-26",
    url: "https://cbseacademic.nic.in/SQP_CLASSXII_2025-26.html",
  },
  {
    year: 2025,
    academicYear: "2024-25",
    url: "https://cbseacademic.nic.in/SQP_CLASSXII_2024-25.html",
  },
  {
    year: 2024,
    academicYear: "2023-24",
    url: "https://cbseacademic.nic.in/SQP_CLASSXII_2023-24.html",
  },
  {
    year: 2023,
    academicYear: "2022-23",
    url: "https://cbseacademic.nic.in/SQP_CLASSXII_2022-23.html",
  },
];

export const TARGET_PYQ_YEARS = [2022, 2023, 2024, 2025, 2026] as const;

export const TARGET_PYQ_SUBJECTS: SubjectId[] = [
  "physics",
  "chemistry",
  "mathematics",
  "computer_science",
  "english",
  "physical_education",
];

export const TARGET_SUBJECT_LABELS: Record<SubjectId, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
  computer_science: "Computer Science",
  english: "English Core",
  physical_education: "Physical Education",
};

export interface DiscoveredOfficialPaperLink {
  id: string;
  subjectId: SubjectId;
  year: number;
  academicYear: string;
  examType: PyqExamType;
  collectionType: PyqCollectionType;
  documentFormat: "pdf" | "zip";
  url: string;
  paperSet: string;
  title: string;
  officialArchivePageUrl: string;
  paperCodeHint?: string;
}

export interface DiscoveredMarkingSchemeLink {
  subjectId: SubjectId;
  year: number;
  examType: PyqExamType;
  url: string;
}

const EXCLUDE_NON_TARGET_PATTERN =
  /applied[_\s-]*math|english[_\s-]*elective|\belective\b|physical[_\s-]*activity[_\s-]*trainer|shorthand|typography|computer[_\s-]*application|sanskrit|hindi|bengali|punjabi|urdu|tamil|telugu|malayalam|kannada|marathi|gujarati|odia|assamese|nepali|tibetan|french|german|russian|spanish|japanese|arabic|persian|\bgraphics\b|home[_\s-]*science|\binformatic|\bi\.p\.|\bmultimedia\b|early[_\s-]*childhood|\bmedical\b|office[_\s-]*procedure|mass[_\s-]*media|\bbiology\b|\bgeography\b|\bhistory\b|\beconomics\b|\bpolitical\b|\bsociology\b|\bpsychology\b|\baccountancy\b|\bbusiness\b|fine[_\s-]*art|\bmusic\b|\bdance\b/i;

/**
 * Maps an official CBSE Class XII filename/URL to one of the 6 target subjects.
 * Strictly excludes similarly named subjects (Applied Maths, English Elective,
 * Physical Activity Trainer, Shorthand English, Typography & Computer Applications).
 */
export function matchTargetSubjectFromHref(rawHref: string): SubjectId | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(rawHref);
    } catch {
      return rawHref;
    }
  })();
  const fileName = decoded.split("/").pop() ?? decoded;

  if (EXCLUDE_NON_TARGET_PATTERN.test(fileName)) return null;

  if (/^(?:91[_\s-])?computer[_\s-]*science\.(pdf|zip)$/i.test(fileName)) {
    return "computer_science";
  }
  if (/computer[_\s-]*science/i.test(fileName)) {
    return "computer_science";
  }

  if (/^(?:75[_\s-])?(?:physical[_\s-]*education|phy[_\s-]*edu)\.(pdf|zip)$/i.test(fileName)) {
    return "physical_education";
  }
  if (/(?:physical[_\s-]*education|phy[_\s-]*edu)/i.test(fileName)) {
    return "physical_education";
  }

  if (/^english[_\s-]*core\.(pdf|zip)$/i.test(fileName) || /^eng[_\s-]*core\.(pdf|zip)$/i.test(fileName)) {
    return "english";
  }
  if (/english.*core|eng[_\s-]*core/i.test(fileName)) {
    return "english";
  }

  if (/^(?:042[_\s-]|55[_\s-])?physics\.(pdf|zip)$/i.test(fileName) || /\bphysics\b/i.test(fileName)) {
    return "physics";
  }

  if (/^(?:043[_\s-]|56[_\s-])?chemistry\.(pdf|zip)$/i.test(fileName) || /\bchemistry\b/i.test(fileName)) {
    return "chemistry";
  }

  if (/^(?:041[_\s-]|65[_\s-])?(?:mathematics|maths|math)\.(pdf|zip)$/i.test(fileName)) {
    return "mathematics";
  }
  if (/\b(?:mathematics|maths)\b/i.test(fileName)) {
    return "mathematics";
  }

  return null;
}

export function academicYearFromExamYear(examYear: number): string {
  const prev = examYear - 1;
  return `${prev}-${String(examYear).slice(-2)}`;
}

/**
 * Deterministic short hash (pure TS, FNV-1a 32-bit hex) so discovery works
 * identically in Node and browser/Vitest without Node-only imports.
 */
function shortStableHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function buildOfficialPaperId(params: {
  collectionType: PyqCollectionType;
  examType: PyqExamType;
  subjectId: SubjectId;
  year: number;
  url: string;
}): string {
  const suffix = shortStableHash(params.url.toLowerCase());
  const prefix =
    params.collectionType === "sample_paper"
      ? "official-cbse-sqp"
      : params.examType === "compartment"
        ? "official-cbse-comptt"
        : "official-cbse-main";
  return `${prefix}-${params.subjectId}-${params.year}-${suffix}`;
}

function encodeCbsePath(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.pathname = parsed.pathname
      .split("/")
      .map((seg) => {
        try {
          return encodeURIComponent(decodeURIComponent(seg));
        } catch {
          return encodeURIComponent(seg);
        }
      })
      .join("/");
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Discovers official Class XII board examination paper links (Main & Compartment)
 * for target subjects and years (2022–2026) from cbse.gov.in HTML.
 * Rejects non-CBSE URLs and Class X links strictly.
 */
export function discoverOfficialPyqLinksFromHtml(
  html: string,
  portalUrl: string = CBSE_PYQ_PORTAL_URL,
  targetYears: readonly number[] = TARGET_PYQ_YEARS
): DiscoveredOfficialPaperLink[] {
  const yearSet = new Set(targetYears);
  const results: DiscoveredOfficialPaperLink[] = [];
  const seenUrls = new Set<string>();
  const hrefRegex = /href\s*=\s*["']([^"']+\.(?:pdf|zip))["']/gi;

  let match: RegExpExecArray | null = null;
  while ((match = hrefRegex.exec(html)) !== null) {
    const rawHref = match[1].trim();
    // Require exact Class XII board question-paper archive path structure
    const pathMatch = rawHref.match(
      /question-paper\/(20\d{2})(-COMPTT)?\/XII\/([^?#]+)$/i
    );
    if (!pathMatch) continue;

    const year = Number(pathMatch[1]);
    if (!yearSet.has(year)) continue;

    const examType: PyqExamType = pathMatch[2] ? "compartment" : "main_board";
    const subjectId = matchTargetSubjectFromHref(pathMatch[3]);
    if (!subjectId) continue;

    const resolvedRaw = resolveCbseUrl(rawHref, portalUrl);
    const resolved = encodeCbsePath(resolvedRaw);
    if (!isAuthoritativeCbseUrl(resolved) || seenUrls.has(resolved)) continue;
    seenUrls.add(resolved);

    const ext = rawHref.toLowerCase().endsWith(".pdf") ? "pdf" : "zip";
    const fileBase = pathMatch[3].replace(/\.(pdf|zip)$/i, "");
    const codeHintMatch = fileBase.match(/^(\d{2,3})[_\s-]/);
    const subjectLabel = TARGET_SUBJECT_LABELS[subjectId];
    const examLabel = examType === "compartment" ? "Compartment" : "Main Board";
    const formatLabel = ext === "zip" ? "All Sets Archive" : "Official Paper PDF";

    results.push({
      id: buildOfficialPaperId({
        collectionType: "board_pyq",
        examType,
        subjectId,
        year,
        url: resolved,
      }),
      subjectId,
      year,
      academicYear: academicYearFromExamYear(year),
      examType,
      collectionType: "board_pyq",
      documentFormat: ext,
      url: resolved,
      paperSet: ext === "zip" ? "All Sets (ZIP)" : "Single PDF",
      title: `CBSE Class XII ${subjectLabel} ${year} — ${examLabel} (${formatLabel})`,
      officialArchivePageUrl: portalUrl,
      paperCodeHint: codeHintMatch ? codeHintMatch[1] : undefined,
    });
  }

  return results.sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    if (a.examType !== b.examType) {
      return a.examType === "main_board" ? -1 : 1;
    }
    return a.subjectId.localeCompare(b.subjectId);
  });
}

/**
 * Discovers official Class XII marking scheme links from cbse.gov.in HTML.
 */
export function discoverOfficialMarkingSchemeLinksFromHtml(
  html: string,
  portalUrl: string = CBSE_MARKING_SCHEME_PORTAL_URL,
  targetYears: readonly number[] = TARGET_PYQ_YEARS
): DiscoveredMarkingSchemeLink[] {
  const yearSet = new Set(targetYears);
  const results: DiscoveredMarkingSchemeLink[] = [];
  const seen = new Set<string>();
  const hrefRegex = /href\s*=\s*["']([^"']+\.(?:pdf|zip))["']/gi;

  let match: RegExpExecArray | null = null;
  while ((match = hrefRegex.exec(html)) !== null) {
    const rawHref = match[1].trim();
    const pathMatch = rawHref.match(
      /marking-scheme\/(20\d{2})(-COMPTT)?\/XII\/([^?#]+)$/i
    );
    if (!pathMatch) continue;

    const year = Number(pathMatch[1]);
    if (!yearSet.has(year)) continue;

    const examType: PyqExamType = pathMatch[2] ? "compartment" : "main_board";
    const subjectId = matchTargetSubjectFromHref(pathMatch[3]);
    if (!subjectId) continue;

    const resolved = encodeCbsePath(resolveCbseUrl(rawHref, portalUrl));
    if (!isAuthoritativeCbseUrl(resolved) || seen.has(resolved)) continue;
    seen.add(resolved);

    results.push({ subjectId, year, examType, url: resolved });
  }

  return results;
}

/**
 * Discovers official Class XII Sample Question Papers (SQP) from cbseacademic.nic.in.
 * Kept strictly separated in `collectionType: "sample_paper"` — never substituted
 * for actual board examination papers.
 */
export function discoverAcademicSamplePaperLinksFromHtml(
  html: string,
  portalUrl: string,
  academicYear: string,
  examYear: number
): DiscoveredOfficialPaperLink[] {
  const results: DiscoveredOfficialPaperLink[] = [];
  const seen = new Set<string>();
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null = null;

  const subjectByRowLabel = (label: string): SubjectId | null => {
    const cleaned = label.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (EXCLUDE_NON_TARGET_PATTERN.test(cleaned)) return null;
    if (/\bcomputer\s*science\b/i.test(cleaned)) return "computer_science";
    if (/\bphysical\s*education\b/i.test(cleaned)) return "physical_education";
    if (/\benglish\s*core\b/i.test(cleaned)) return "english";
    if (/\bphysics\b/i.test(cleaned)) return "physics";
    if (/\bchemistry\b/i.test(cleaned)) return "chemistry";
    if (/\bmathematics\b/i.test(cleaned)) return "mathematics";
    return null;
  };

  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    const subjectId = subjectByRowLabel(rowHtml);
    if (!subjectId) continue;

    const sqpMatch = rowHtml.match(
      /href\s*=\s*["']([^"']*SQP[^"']*\.pdf)["']/i
    );
    if (!sqpMatch) continue;
    const rawSqpHref = sqpMatch[1].trim();
    if (/VIC|Blind|HI_/i.test(rawSqpHref)) continue;

    const resolved = encodeCbsePath(resolveCbseUrl(rawSqpHref, portalUrl));
    if (!isAuthoritativeCbseUrl(resolved) || seen.has(resolved)) continue;
    seen.add(resolved);

    results.push({
      id: buildOfficialPaperId({
        collectionType: "sample_paper",
        examType: "main_board",
        subjectId,
        year: examYear,
        url: resolved,
      }),
      subjectId,
      year: examYear,
      academicYear,
      examType: "main_board",
      collectionType: "sample_paper",
      documentFormat: "pdf",
      url: resolved,
      paperSet: "SQP",
      title: `CBSE Class XII ${TARGET_SUBJECT_LABELS[subjectId]} ${academicYear} — Official Sample Paper`,
      officialArchivePageUrl: portalUrl,
    });
  }

  return results;
}
