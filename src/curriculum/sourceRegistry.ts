import type { OfficialSourceEntry, SubjectId } from "../types";

export const CBSE_BASE_URL = "https://cbseacademic.nic.in";
export const CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27 =
  "https://cbseacademic.nic.in/curriculum_2027.html";
export const CBSE_PRIOR_CURRICULUM_PORTAL_2025_26 =
  "https://cbseacademic.nic.in/curriculum_2026.html";
export const CBSE_CIRCULARS_PORTAL = "https://cbseacademic.nic.in/circulars.html";

const AUTHORITATIVE_CBSE_HOSTS = new Set([
  "cbseacademic.nic.in",
  "www.cbseacademic.nic.in",
  "cbse.gov.in",
  "www.cbse.gov.in",
]);

/**
 * Validates that a curriculum source URL belongs exclusively to an official CBSE domain.
 * Third-party educational sites are never treated as authoritative sources.
 */
export function isAuthoritativeCbseUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return AUTHORITATIVE_CBSE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveCbseUrl(href: string, baseUrl = CBSE_BASE_URL): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

export const SUBJECT_CODE_BY_ID: Record<SubjectId, string> = {
  physics: "042",
  chemistry: "043",
  mathematics: "041",
  computer_science: "083",
  english: "301",
  physical_education: "048",
};

/**
 * Centralized Official CBSE Source Registry for Class 12 (CBSE 2026–27 baseline).
 */
export const OFFICIAL_CBSE_SOURCE_REGISTRY: OfficialSourceEntry[] = [
  {
    id: "cbse-portal-2026-27",
    name: "CBSE Academic Curriculum Portal (2026–27)",
    url: CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27,
    sourceType: "curriculum_portal",
    academicYear: "CBSE 2026–27",
    description:
      "Primary CBSE Senior Secondary curriculum index listing official subject PDFs and academic circulars.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-portal-main",
    name: "CBSE Academic Curriculum Root",
    url: `${CBSE_BASE_URL}/curriculum.html`,
    sourceType: "curriculum_portal",
    academicYear: "CBSE 2026–27",
    description:
      "Official root curriculum directory used to detect transition to newer academic years (e.g., 2027–28).",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-srsec-overview-2026-27",
    name: "Senior Secondary Initial Pages & Guidelines (2026–27)",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Curriculum_SecP2_2026-27.pdf`,
    sourceType: "curriculum_overview",
    academicYear: "CBSE 2026–27",
    description:
      "Official CBSE Senior Secondary general assessment, scheme of studies, and examination guidelines.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-circulars",
    name: "CBSE Academic Circulars & Assessment Notices",
    url: CBSE_CIRCULARS_PORTAL,
    sourceType: "circulars_portal",
    academicYear: "CBSE 2026–27",
    description:
      "Official CBSE academic circulars covering curriculum updates, practical exam instructions, and reductions.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-physics-042",
    name: "CBSE Physics (Code 042) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Physics_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "physics",
    subjectCode: "042",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII Physics (042) theory & practical syllabus.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-chemistry-043",
    name: "CBSE Chemistry (Code 043) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Chemistry_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "chemistry",
    subjectCode: "043",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII Chemistry (043) theory & practical syllabus.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-chemistry-043-rm",
    name: "CBSE Chemistry (Code 043) Reduced/Modified Reference PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Chemistry_SecP2_2026-27_RM.pdf`,
    sourceType: "reduced_modified_pdf",
    subjectId: "chemistry",
    subjectCode: "043",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Chemistry rationalised/modified curriculum notice PDF.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-mathematics-041",
    name: "CBSE Mathematics (Code 041) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Maths_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "mathematics",
    subjectCode: "041",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII Mathematics (041) theory & internal assessment.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-cs-083",
    name: "CBSE Computer Science (Code 083) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/Computer_Science_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "computer_science",
    subjectCode: "083",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII Computer Science (083) Python, Networks & SQL syllabus.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-english-301",
    name: "CBSE English Core (Code 301) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/English_core_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "english",
    subjectCode: "301",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII English Core (301) Reading, Writing & NCERT Flamingo/Vistas.",
    enabled: true,
    checkFrequencyDays: 7,
  },
  {
    id: "cbse-pe-048",
    name: "CBSE Physical Education (Code 048) Official Syllabus PDF",
    url: `${CBSE_BASE_URL}/web_material/CurriculumMain27/SecPart2/PhysicalEducation_SecP2_2026-27.pdf`,
    sourceType: "subject_syllabus_pdf",
    subjectId: "physical_education",
    subjectCode: "048",
    academicYear: "CBSE 2026–27",
    description: "Official CBSE Class XI–XII Physical Education (048) theory & practical syllabus.",
    enabled: true,
    checkFrequencyDays: 7,
  },
];

const SUBJECT_LINK_PATTERNS: Array<{ subjectId: SubjectId; regex: RegExp }> = [
  { subjectId: "physics", regex: /\/Physics_(?:SrSec|SecP2)[^"']*\.pdf$/i },
  { subjectId: "chemistry", regex: /\/Chemistry_(?:SrSec|SecP2)[^"']*?(?<!_RM)\.pdf$/i },
  { subjectId: "mathematics", regex: /\/Maths_(?:SrSec|SecP2)[^"']*\.pdf$/i },
  { subjectId: "computer_science", regex: /\/Computer_Science_(?:SrSec|SecP2)[^"']*\.pdf$/i },
  { subjectId: "english", regex: /\/English_core_(?:SrSec|SecP2)[^"']*\.pdf$/i },
  { subjectId: "physical_education", regex: /\/PhysicalEducation_(?:SrSec|SecP2)[^"']*\.pdf$/i },
];

/**
 * Dynamically discovers the latest official PDF URLs published on a CBSE curriculum portal HTML page.
 * Rejects any non-CBSE hosts.
 */
export function discoverSubjectUrlsFromPortalHtml(
  html: string,
  portalUrl: string = CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27
): Partial<Record<SubjectId, string>> {
  const discovered: Partial<Record<SubjectId, string>> = {};
  const hrefRegex = /href\s*=\s*["']([^"']+\.pdf)["']/gi;
  let match: RegExpExecArray | null = null;

  while ((match = hrefRegex.exec(html)) !== null) {
    const rawHref = match[1].trim();
    if (/Hi_Sec|Applied_Math|Elective|XI_/i.test(rawHref)) continue;
    const resolved = resolveCbseUrl(rawHref, portalUrl);
    if (!isAuthoritativeCbseUrl(resolved)) continue;

    for (const rule of SUBJECT_LINK_PATTERNS) {
      if (!discovered[rule.subjectId] && rule.regex.test(rawHref)) {
        discovered[rule.subjectId] = resolved;
      }
    }
  }
  return discovered;
}

/**
 * Extracts official curriculum circular links relevant to Senior Secondary syllabus/assessment.
 */
export function discoverRelevantCircularLinks(
  html: string,
  baseUrl = CBSE_CIRCULARS_PORTAL
): Array<{ title: string; url: string }> {
  const results: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  const anchorRegex = /<a[^>]+href\s*=\s*["']([^"']+\.(?:pdf|html))["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null = null;

  while ((match = anchorRegex.exec(html)) !== null) {
    const href = match[1].trim();
    const rawText = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!/(curriculum|syllabus|assessment|practical|rationali|sample\s*question|examination)/i.test(rawText + " " + href)) {
      continue;
    }
    const url = resolveCbseUrl(href, baseUrl);
    if (!isAuthoritativeCbseUrl(url) || seen.has(url)) continue;
    seen.add(url);
    results.push({ title: rawText || href, url });
    if (results.length >= 12) break;
  }
  return results;
}
