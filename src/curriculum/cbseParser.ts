import type {
  ExtractedChapterSpec,
  ExtractedSubjectSyllabus,
  ExtractedTopicNode,
  SubjectId,
} from "../types";
import { SUBJECT_CODE_BY_ID } from "./sourceRegistry.ts";

export interface ExtractedPdfPage {
  pageNumber: number;
  text: string;
}

const SUBJECT_NAMES: Record<SubjectId, string> = {
  physics: "Physics",
  chemistry: "Chemistry",
  mathematics: "Mathematics",
  computer_science: "Computer Science",
  english: "English Core",
  physical_education: "Physical Education",
};

const EXPECTED_THEORY_MARKS: Record<SubjectId, number> = {
  physics: 70,
  chemistry: 70,
  mathematics: 80,
  computer_science: 70,
  english: 80,
  physical_education: 70,
};

/**
 * Normalizes minor PDF extraction noise (collapsed multiple spaces, weird bullets, hyphen-wraps)
 * so formatting shifts never trigger false-positive syllabus change reports.
 */
export function normalizePdfTextLine(line: string): string {
  return line
    .replace(/\u00a0/g, " ")
    .replace(/[•●▪▫]/g, "•")
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyCanonicalKey(subjectId: SubjectId, unitCode: string, title: string): string {
  const cleanTitle = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const cleanUnit = unitCode
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `cbse:${subjectId}:${cleanUnit ? `${cleanUnit}:` : ""}${cleanTitle}`;
}

function splitTopicsFromLines(lines: string[], pageReference: string): ExtractedTopicNode[] {
  const cleaned = lines
    .map((l) => l.replace(/^[•\-–\d.)\s]+/, "").trim())
    .filter((l) => l.length >= 3 && !/^(page\s+\d+|\d+)$/i.test(l));

  const joined = cleaned.join(" ");
  if (!joined) return [];

  // Split into meaningful topic phrases by sentence / semicolon / bullet boundaries
  const chunks = joined
    .split(/(?:(?<=[.;])\s+|•\s*)/)
    .map((c) => c.replace(/[.;:\s]+$/, "").trim())
    .filter((c) => c.length >= 4);

  const topics: ExtractedTopicNode[] = [];
  for (const chunk of chunks.slice(0, 12)) {
    const colonIdx = chunk.indexOf(":");
    if (colonIdx > 2 && colonIdx < 45) {
      const heading = chunk.slice(0, colonIdx).trim();
      const rest = chunk
        .slice(colonIdx + 1)
        .split(/,\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      topics.push({
        title: heading,
        subtopics: rest,
        pageReference,
      });
    } else {
      const subParts = chunk
        .split(/,\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const title =
        subParts.length > 2
          ? subParts.slice(0, 2).join(", ")
          : chunk.slice(0, 90);
      topics.push({
        title,
        subtopics: subParts.length > 2 ? subParts.slice(2, 10) : [],
        pageReference,
      });
    }
  }
  return topics;
}

function extractPrescribedBooks(pages: ExtractedPdfPage[]): string[] {
  const books: string[] = [];
  const fullLines = pages.flatMap((p) => p.text.split("\n").map(normalizePdfTextLine));
  let inBooks = false;
  for (const line of fullLines) {
    if (/^(Prescribed\s+Books|Suggested\s+Reading\s+Material)/i.test(line)) {
      inBooks = true;
      continue;
    }
    if (inBooks) {
      if (!line || /^(Note:|Links|QUESTION\s+PAPER|PRACTICAL|Class\s+XII)/i.test(line)) {
        if (books.length > 0) break;
        continue;
      }
      if (line.length > 8 && books.length < 8) {
        books.push(line.replace(/^\d+[.)]\s*/, "").trim());
      }
    }
  }
  return Array.from(new Set(books));
}

function extractPracticalSummary(pages: ExtractedPdfPage[]): string[] {
  const summary: string[] = [];
  for (const p of pages) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    let inPractical = false;
    for (const line of lines) {
      if (/\b(PRACTICALS?|EVALUATION\s+SCHEME|INTERNAL\s+ASSESSMENT)\b/i.test(line)) {
        inPractical = true;
      }
      if (
        inPractical &&
        line.length >= 6 &&
        line.length <= 140 &&
        !/(visually\s+impaired|visually\s+challenged)/i.test(line)
      ) {
        if (
          /^(Max\.?\s*Marks|Time|Total|Experiments|Project|Practical|Evaluation|Viva|Investigatory|Internal|Listening|Speaking)/i.test(
            line
          )
        ) {
          summary.push(`${line} (p. ${p.pageNumber})`);
        }
      }
      if (summary.length >= 8) break;
    }
    if (summary.length >= 8) break;
  }
  return Array.from(new Set(summary));
}

function extractAcademicYearFromPages(pages: ExtractedPdfPage[], fallback: string): string {
  const text = pages.map((p) => p.text).join("\n");
  const match27 = /\b2026\s*[–-]\s*27\b/.exec(text);
  if (match27) return "CBSE 2026–27";
  const matchDynamic = /\b(20\d{2})\s*[–-]\s*(\d{2})\b/.exec(text);
  if (matchDynamic) return `CBSE ${matchDynamic[1]}–${matchDynamic[2]}`;
  return fallback;
}

/**
 * Finds the slice of pages relevant to Class XII within CBSE combined XI-XII PDFs.
 */
function selectClass12Pages(pages: ExtractedPdfPage[], subjectId: SubjectId): ExtractedPdfPage[] {
  if (pages.length <= 4) return pages;

  let startIdx = -1;
  for (let i = 0; i < pages.length; i++) {
    const txt = pages[i].text;
    const isPhysicsStart =
      subjectId === "physics" &&
      /CLASS\s*XII/i.test(txt) &&
      (/Unit[–-]I\s+Electrostatics/i.test(txt) || /Chapter[–-]1:/i.test(txt));
    const isChemStart =
      subjectId === "chemistry" &&
      /COURSE\s+STRUCTURE/i.test(txt) &&
      /CLASS\s*XII/i.test(txt);
    const isMathsStart =
      subjectId === "mathematics" &&
      /COURSE\s+STRUCTURE/i.test(txt) &&
      /CLASS\s*[–-]?\s*XII/i.test(txt);
    const isCsStart =
      subjectId === "computer_science" &&
      /Class\s+XII/i.test(txt) &&
      /Computational\s+Thinking\s+and\s+Programming\s*[–-]\s*2/i.test(txt);
    const isEngStart =
      subjectId === "english" &&
      /ENGLISH\s+CORE/i.test(txt) &&
      /CLASS\s*[–-]?\s*XII/i.test(txt);
    const isPeStart =
      subjectId === "physical_education" &&
      /Physical\s+Education/i.test(txt) &&
      /Class\s+XII/i.test(txt);

    if (
      isPhysicsStart ||
      isChemStart ||
      isMathsStart ||
      isCsStart ||
      isEngStart ||
      isPeStart
    ) {
      startIdx = i;
      break;
    }
  }

  if (startIdx >= 0) {
    return pages.slice(startIdx);
  }

  // Generic Class XII transition heuristic (second occurrence or second half)
  const genericIdx = pages.findIndex(
    (p, idx) => idx >= Math.floor(pages.length / 3) && /\bCLASS\s*[–-]?\s*XII\b/i.test(p.text)
  );
  return genericIdx >= 0 ? pages.slice(genericIdx) : pages;
}

function makeChapter(params: {
  subjectId: SubjectId;
  unitCode: string;
  unitTitle: string;
  chapterNumber?: number;
  chapterTitle: string;
  rawTopicLines: string[];
  officialWeightage: number | null;
  weightageNote?: string;
  learningObjectives?: string[];
  practicalRequirements: string[];
  assessmentComponents: string[];
  prescribedBooks: string[];
  pageNumbers: number[];
  sourceUrl: string;
  documentHash: string;
  confidence?: "high" | "medium" | "low";
}): ExtractedChapterSpec {
  const uniquePages = Array.from(new Set(params.pageNumbers)).sort((a, b) => a - b);
  const pageReference =
    uniquePages.length === 0
      ? "p. 1"
      : uniquePages.length === 1
        ? `p. ${uniquePages[0]}`
        : `pp. ${uniquePages[0]}–${uniquePages[uniquePages.length - 1]}`;

  return {
    canonicalKey: slugifyCanonicalKey(
      params.subjectId,
      params.unitCode,
      params.chapterTitle
    ),
    subjectId: params.subjectId,
    unitCode: params.unitCode,
    unitTitle: params.unitTitle,
    chapterNumber: params.chapterNumber,
    chapterTitle: params.chapterTitle,
    topics: splitTopicsFromLines(params.rawTopicLines, pageReference),
    officialWeightage: params.officialWeightage,
    weightageNote: params.weightageNote,
    learningObjectives: params.learningObjectives ?? [],
    practicalRequirements: params.practicalRequirements,
    assessmentComponents: params.assessmentComponents,
    prescribedBooks: params.prescribedBooks,
    pageReference,
    originType: "official_cbse",
    extractionConfidence: params.confidence ?? "high",
    sourceUrl: params.sourceUrl,
    sourceDocumentHash: params.documentHash,
  };
}

function parsePhysicsClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
} {
  const unitMarks = new Map<string, number>();
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];

  // Overview table on first Class XII page (handles wrapped standalone marks lines e.g. "16")
  const firstLines = pages[0]?.text.split("\n").map(normalizePdfTextLine) ?? [];
  const rawUnitMarks = new Map<string, number>();
  for (let i = 0; i < firstLines.length; i++) {
    const line = firstLines[i];
    const inline = /^Unit[–-]([IVX]+)\s+(.+?)\s+(\d{1,2})$/i.exec(line);
    if (inline) {
      const code = `Unit ${inline[1].toUpperCase()}`;
      const marks = Number(inline[3]);
      rawUnitMarks.set(code, marks);
      unitWeightages.push({
        unitTitle: `${code}: ${inline[2].trim()}`,
        marks,
        pageReference: `p. ${pages[0].pageNumber}`,
      });
      continue;
    }
    const headerOnly = /^Unit[–-]([IVX]+)\s+(.+)$/i.exec(line);
    if (headerOnly) {
      const code = `Unit ${headerOnly[1].toUpperCase()}`;
      const nextLine = firstLines[i + 1] ?? "";
      const nextStandalone = /^(\d{1,2})$/.exec(nextLine);
      if (nextStandalone) {
        const marks = Number(nextStandalone[1]);
        rawUnitMarks.set(code, marks);
        unitWeightages.push({
          unitTitle: `${code}: ${headerOnly[2].trim()}`,
          marks,
          pageReference: `p. ${pages[0].pageNumber}`,
        });
      }
    }
  }

  // CBSE Physics groups combined unit marks: I+II, III+IV, V+VI, VII+VIII, IX
  const groupedPairs: Array<[string, string]> = [
    ["Unit I", "Unit II"],
    ["Unit III", "Unit IV"],
    ["Unit V", "Unit VI"],
    ["Unit VII", "Unit VIII"],
  ];
  for (const [k, v] of rawUnitMarks.entries()) {
    unitMarks.set(k, v);
  }
  for (const [first, second] of groupedPairs) {
    if (rawUnitMarks.has(first) && !unitMarks.has(second)) {
      unitMarks.set(second, rawUnitMarks.get(first)!);
    }
  }

  // Group Physics units: CBSE groups Unit I+II=16, III+IV=17, V+VI=18, VII+VIII=12, IX=7
  const chapters: ExtractedChapterSpec[] = [];
  let currentUnitCode = "Unit I";
  let currentUnitTitle = "Electrostatics";
  let activeChapter: {
    unitCode: string;
    unitTitle: string;
    num: number;
    title: string;
    lines: string[];
    pages: number[];
  } | null = null;

  const flush = () => {
    if (!activeChapter) return;
    const unitGroupMarks = unitMarks.get(activeChapter.unitCode) ?? null;
    chapters.push(
      makeChapter({
        subjectId: "physics",
        unitCode: activeChapter.unitCode,
        unitTitle: activeChapter.unitTitle,
        chapterNumber: activeChapter.num,
        chapterTitle: activeChapter.title,
        rawTopicLines: activeChapter.lines,
        officialWeightage: unitGroupMarks,
        weightageNote:
          unitGroupMarks !== null
            ? `CBSE unit-group weightage (${unitGroupMarks} marks across unit block)`
            : "CBSE publishes combined unit-group marks",
        practicalRequirements: practicals,
        assessmentComponents: ["Theory 70 Marks", "Practical 30 Marks"],
        prescribedBooks,
        pageNumbers: activeChapter.pages,
        sourceUrl,
        documentHash,
      })
    );
    activeChapter = null;
  };

  for (const p of pages.slice(1)) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    for (const line of lines) {
      if (/^(PRACTICALS|EVALUATION\s+SCHEME|Prescribed\s+Books)/i.test(line)) {
        flush();
        break;
      }
      const unitMatch = /^Unit\s*([IVX]+)\s*:\s*(.+)$/i.exec(line);
      if (unitMatch) {
        flush();
        currentUnitCode = `Unit ${unitMatch[1].toUpperCase()}`;
        currentUnitTitle = unitMatch[2].trim();
        continue;
      }
      const chMatch = /^Chapter[–-](\d+)\s*:\s*(.+)$/i.exec(line);
      if (chMatch) {
        flush();
        activeChapter = {
          unitCode: currentUnitCode,
          unitTitle: currentUnitTitle,
          num: Number(chMatch[1]),
          title: chMatch[2].trim(),
          lines: [],
          pages: [p.pageNumber],
        };
        continue;
      }
      if (activeChapter && line.length > 2) {
        activeChapter.lines.push(line);
        if (!activeChapter.pages.includes(p.pageNumber)) {
          activeChapter.pages.push(p.pageNumber);
        }
      }
    }
  }
  flush();

  return { unitWeightages, chapters };
}

function parseChemistryClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
} {
  const marksByUnitNum = new Map<number, number>();
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];

  for (const line of pages[0]?.text.split("\n").map(normalizePdfTextLine) ?? []) {
    const m = /^(\d{1,2})\s+(.+?)\s+(\d{1,2})$/.exec(line);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) {
      const unitNum = Number(m[1]);
      const marks = Number(m[3]);
      marksByUnitNum.set(unitNum, marks);
      unitWeightages.push({
        unitTitle: `Unit ${unitNum}: ${m[2].trim()}`,
        marks,
        pageReference: `p. ${pages[0].pageNumber}`,
      });
    }
  }

  const chapters: ExtractedChapterSpec[] = [];
  let active: {
    num: number;
    title: string;
    lines: string[];
    pages: number[];
  } | null = null;

  const flush = () => {
    if (!active) return;
    const marks = marksByUnitNum.get(active.num) ?? null;
    chapters.push(
      makeChapter({
        subjectId: "chemistry",
        unitCode: `Unit ${active.num}`,
        unitTitle: active.title,
        chapterNumber: active.num,
        chapterTitle: active.title,
        rawTopicLines: active.lines,
        officialWeightage: marks,
        weightageNote:
          marks !== null ? `Official CBSE Chemistry unit marks: ${marks}` : undefined,
        practicalRequirements: practicals,
        assessmentComponents: ["Theory 70 Marks", "Practical 30 Marks"],
        prescribedBooks,
        pageNumbers: active.pages,
        sourceUrl,
        documentHash,
      })
    );
    active = null;
  };

  for (const p of pages) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    for (const line of lines) {
      if (/^(Note:\s*The\s+following\s+topics|PRACTICAL)/i.test(line)) {
        flush();
        return { unitWeightages, chapters };
      }
      const um = /^Unit\s+(\d+)\s*:\s*(.+)$/i.exec(line);
      if (um) {
        flush();
        active = {
          num: Number(um[1]),
          title: um[2].trim(),
          lines: [],
          pages: [p.pageNumber],
        };
        continue;
      }
      if (active && line.length > 2) {
        active.lines.push(line);
        if (!active.pages.includes(p.pageNumber)) active.pages.push(p.pageNumber);
      }
    }
  }
  flush();

  return { unitWeightages, chapters };
}

function parseMathematicsClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
} {
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];
  const marksByRoman = new Map<string, number>();

  const mathsFirstLines = pages[0]?.text.split("\n").map(normalizePdfTextLine) ?? [];
  for (let i = 0; i < mathsFirstLines.length; i++) {
    const line = mathsFirstLines[i];
    const m = /^([IVX]+)\.\s+(.+?)\s+(\d{1,2})$/.exec(line);
    if (m) {
      const roman = m[1].toUpperCase();
      const marks = Number(m[3]);
      marksByRoman.set(roman, marks);
      unitWeightages.push({
        unitTitle: `Unit ${roman}: ${m[2].trim()}`,
        marks,
        pageReference: `p. ${pages[0].pageNumber}`,
      });
      continue;
    }
    const headerOnly = /^([IVX]+)\.\s+(.+)$/.exec(line);
    const nextNum = /^(\d{1,2})$/.exec(mathsFirstLines[i + 1] ?? "");
    if (headerOnly && nextNum) {
      const roman = headerOnly[1].toUpperCase();
      const marks = Number(nextNum[1]);
      marksByRoman.set(roman, marks);
      unitWeightages.push({
        unitTitle: `Unit ${roman}: ${headerOnly[2].trim()}`,
        marks,
        pageReference: `p. ${pages[0].pageNumber}`,
      });
    }
  }

  const chapters: ExtractedChapterSpec[] = [];
  let unitRoman = "I";
  let unitTitle = "Relations and Functions";
  let active: {
    unitCode: string;
    unitTitle: string;
    num: number;
    title: string;
    lines: string[];
    pages: number[];
    unitMarks: number | null;
  } | null = null;

  const flush = () => {
    if (!active) return;
    chapters.push(
      makeChapter({
        subjectId: "mathematics",
        unitCode: active.unitCode,
        unitTitle: active.unitTitle,
        chapterNumber: active.num,
        chapterTitle: active.title,
        rawTopicLines: active.lines,
        officialWeightage: active.unitMarks,
        weightageNote:
          active.unitMarks !== null
            ? `Official unit weightage (${active.unitCode}): ${active.unitMarks} marks`
            : undefined,
        practicalRequirements: practicals,
        assessmentComponents: ["Theory 80 Marks", "Internal Assessment 20 Marks"],
        prescribedBooks,
        pageNumbers: active.pages,
        sourceUrl,
        documentHash,
      })
    );
    active = null;
  };

  for (const p of pages) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    for (const line of lines) {
      if (
        chapters.length > 0 &&
        /^(QUESTION\s+PAPER\s+DESIGN|INTERNAL\s+ASSESSMENT)/i.test(line)
      ) {
        flush();
        return { unitWeightages, chapters };
      }
      const um = /^Unit[–-]([IVX]+)\s*:\s*(.+)$/i.exec(line);
      if (um) {
        flush();
        unitRoman = um[1].toUpperCase();
        unitTitle = um[2].trim();
        continue;
      }
      const chM = /^(\d+)\.\s+([A-Z][A-Za-z0-9\s,&()\-–]+)$/.exec(line);
      if (chM && chM[2].trim().length <= 65 && !/^(Total|Internal|One Paper)/i.test(chM[2])) {
        flush();
        active = {
          unitCode: `Unit ${unitRoman}`,
          unitTitle,
          num: Number(chM[1]),
          title: chM[2].trim(),
          lines: [],
          pages: [p.pageNumber],
          unitMarks: marksByRoman.get(unitRoman) ?? null,
        };
        continue;
      }
      if (active && line.length > 2 && !/^\(\d{4}-\d{2}\)$/.test(line)) {
        active.lines.push(line);
        if (!active.pages.includes(p.pageNumber)) active.pages.push(p.pageNumber);
      }
    }
  }
  flush();

  return { unitWeightages, chapters };
}

function parseComputerScienceClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
  learningOutcomes: string[];
} {
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];
  const marksByUnit = new Map<number, number>();
  const learningOutcomes: string[] = [];

  const csFirstLines = pages[0]?.text.split("\n").map(normalizePdfTextLine) ?? [];
  for (let i = 0; i < csFirstLines.length; i++) {
    const line = csFirstLines[i];
    const m = /^(\d)\s+([A-Za-z].+?)\s+(\d{2})$/.exec(line);
    if (m) {
      marksByUnit.set(Number(m[1]), Number(m[3]));
      unitWeightages.push({
        unitTitle: `Unit ${m[1]}: ${m[2].trim()}`,
        marks: Number(m[3]),
        pageReference: `p. ${pages[0].pageNumber}`,
      });
    } else if (/^([1-3])$/.test(line) && csFirstLines[i + 1]) {
      // Multi-line table row: "1" -> "Computational Thinking and" -> "Programming - 2" -> "40"
      const unitNum = Number(line);
      let nameParts: string[] = [];
      let foundMarks: number | null = null;
      for (let j = i + 1; j < Math.min(csFirstLines.length, i + 6); j++) {
        const candidate = csFirstLines[j];
        if (/^(\d{2})$/.test(candidate)) {
          foundMarks = Number(candidate);
          break;
        }
        const trailing = /^(.+?)\s+(\d{2})$/.exec(candidate);
        if (trailing) {
          nameParts.push(trailing[1].trim());
          foundMarks = Number(trailing[2]);
          break;
        }
        if (/^(Total|[1-3])$/i.test(candidate)) break;
        nameParts.push(candidate);
      }
      if (foundMarks !== null && !marksByUnit.has(unitNum)) {
        marksByUnit.set(unitNum, foundMarks);
        unitWeightages.push({
          unitTitle: `Unit ${unitNum}: ${nameParts.join(" ").trim()}`,
          marks: foundMarks,
          pageReference: `p. ${pages[0].pageNumber}`,
        });
      }
    }
    const lo = /^[a-e]\)\s+(.+)$/i.exec(line);
    if (lo) learningOutcomes.push(lo[1].trim());
  }

  const chapters: ExtractedChapterSpec[] = [];
  let active: {
    num: number;
    title: string;
    lines: string[];
    pages: number[];
  } | null = null;

  const flush = () => {
    if (!active) return;
    const marks = marksByUnit.get(active.num) ?? null;
    chapters.push(
      makeChapter({
        subjectId: "computer_science",
        unitCode: `Unit ${active.num}`,
        unitTitle: active.title,
        chapterNumber: active.num,
        chapterTitle: active.title,
        rawTopicLines: active.lines,
        officialWeightage: marks,
        weightageNote:
          marks !== null ? `Official CBSE Unit ${active.num} marks: ${marks}` : undefined,
        learningObjectives: learningOutcomes,
        practicalRequirements: practicals,
        assessmentComponents: ["Theory 70 Marks", "Practical & Project 30 Marks"],
        prescribedBooks,
        pageNumbers: active.pages,
        sourceUrl,
        documentHash,
      })
    );
    active = null;
  };

  for (const p of pages) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    for (const line of lines) {
      if (/^(5\.\s+Practical|6\.\s+Suggested|Suggested\s+Practical)/i.test(line)) {
        flush();
        return { unitWeightages, chapters, learningOutcomes };
      }
      const um = /^Unit\s+(\d)\s*:\s*(.+)$/i.exec(line);
      if (um) {
        flush();
        active = {
          num: Number(um[1]),
          title: um[2].trim(),
          lines: [],
          pages: [p.pageNumber],
        };
        continue;
      }
      if (active && line.length > 2) {
        active.lines.push(line);
        if (!active.pages.includes(p.pageNumber)) active.pages.push(p.pageNumber);
      }
    }
  }
  flush();

  return { unitWeightages, chapters, learningOutcomes };
}

function parseEnglishCoreClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
} {
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [
    { unitTitle: "Section A: Reading Skills", marks: 22, pageReference: `p. ${pages[0]?.pageNumber ?? 10}` },
    { unitTitle: "Section B: Creative Writing Skills", marks: 18, pageReference: `p. ${pages[0]?.pageNumber ?? 10}` },
    { unitTitle: "Section C: Literature (Flamingo & Vistas)", marks: 40, pageReference: `p. ${pages[1]?.pageNumber ?? 11}` },
  ];

  const chapters: ExtractedChapterSpec[] = [];
  const fullLines = pages.flatMap((p) =>
    p.text.split("\n").map((l) => ({ line: normalizePdfTextLine(l), page: p.pageNumber }))
  );

  // Reading + Writing core modules
  chapters.push(
    makeChapter({
      subjectId: "english",
      unitCode: "Section A",
      unitTitle: "Reading Comprehension Skills",
      chapterNumber: 1,
      chapterTitle: "Unseen Reading & Case-Based Factual Passages",
      rawTopicLines: ["Unseen Factual/Descriptive/Literary Passage (12m)", "Unseen Case-Based Factual Passage with statistical data (10m)"],
      officialWeightage: 22,
      practicalRequirements: practicals,
      assessmentComponents: ["Theory 80 Marks", "ALS + Project Work 20 Marks"],
      prescribedBooks,
      pageNumbers: [pages[0]?.pageNumber ?? 10],
      sourceUrl,
      documentHash,
    }),
    makeChapter({
      subjectId: "english",
      unitCode: "Section B",
      unitTitle: "Creative Writing Skills",
      chapterNumber: 2,
      chapterTitle: "Notices, Invitations, Formal Letters & Article/Report Writing",
      rawTopicLines: ["Notice Writing (50 words, 4m)", "Formal/Informal Invitation & Reply (50 words, 4m)", "Job Application & Letters to Editor (120-150 words, 5m)", "Article / Report Writing (120-150 words, 5m)"],
      officialWeightage: 18,
      practicalRequirements: practicals,
      assessmentComponents: ["Theory 80 Marks", "ALS + Project Work 20 Marks"],
      prescribedBooks,
      pageNumbers: [pages[0]?.pageNumber ?? 10],
      sourceUrl,
      documentHash,
    })
  );

  // Extract Flamingo & Vistas titles from Prescribed Books section
  let currentBook = "";
  let litCounter = 3;
  for (const { line, page } of fullLines) {
    if (/^\d+\.\s*Flamingo:/i.test(line)) {
      currentBook = "Flamingo (NCERT)";
      continue;
    }
    if (/^\d+\.\s*Vistas:/i.test(line)) {
      currentBook = "Vistas (NCERT)";
      continue;
    }
    if (/^(INTERNAL\s+ASSESSMENT|ENGLISH\s+CORE\s+QUESTION)/i.test(line)) {
      currentBook = "";
      continue;
    }
    if (currentBook && /^•\s+/.test(line)) {
      const title = line.replace(/^•\s+/, "").trim();
      if (title.length >= 3) {
        chapters.push(
          makeChapter({
            subjectId: "english",
            unitCode: "Section C",
            unitTitle: `Literature — ${currentBook}`,
            chapterNumber: litCounter++,
            chapterTitle: `${title}`,
            rawTopicLines: [`${currentBook}: ${title}`, "Extract comprehension, inferential short answer, analytical long answer"],
            officialWeightage: 40,
            weightageNote: "Combined Section C Literature weightage: 40 marks",
            practicalRequirements: practicals,
            assessmentComponents: ["Theory 80 Marks", "Internal Assessment 20 Marks"],
            prescribedBooks,
            pageNumbers: [page],
            sourceUrl,
            documentHash,
          })
        );
      }
    }
  }

  return { unitWeightages, chapters };
}

function parsePhysicalEducationClass12(
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): {
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
} {
  const unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];
  const marksByUnit = new Map<number, number>();
  const titleByUnit = new Map<number, string>();

  // Parse overview marks table on first Class XII page (supports wrapped Unit 3 title/marks)
  const peFirstLines = pages[0]?.text.split("\n").map(normalizePdfTextLine) ?? [];
  for (let i = 0; i < peFirstLines.length; i++) {
    const line = peFirstLines[i];
    const m = /^UNIT\s+(\d{1,2})\s+(.+?)\s+(\d{2})(?:\s*\+\s*\d+\s*b\*)?$/i.exec(line);
    if (m) {
      const num = Number(m[1]);
      const title = m[2].trim();
      const marks = Number(m[3]);
      marksByUnit.set(num, marks);
      titleByUnit.set(num, title);
      unitWeightages.push({
        unitTitle: `Unit ${num}: ${title}`,
        marks,
        pageReference: `p. ${pages[0].pageNumber}`,
      });
      continue;
    }
    const wrappedStart = /^UNIT\s+(\d{1,2})\s+(.+)$/i.exec(line);
    if (wrappedStart) {
      const num = Number(wrappedStart[1]);
      const titleParts = [wrappedStart[2].trim()];
      let foundMarks: number | null = null;
      for (let j = i + 1; j < Math.min(peFirstLines.length, i + 4); j++) {
        const nextL = peFirstLines[j];
        const marksMatch = /^(\d{2})(?:\s*\+\s*\d+\s*b\*)?$/i.exec(nextL);
        if (marksMatch) {
          foundMarks = Number(marksMatch[1]);
          break;
        }
        if (/^(UNIT\s+\d+|PRACTICAL)/i.test(nextL)) break;
        titleParts.push(nextL);
      }
      const cleanTitle = titleParts.join(" ").trim();
      if (!titleByUnit.has(num)) {
        titleByUnit.set(num, cleanTitle);
      }
      if (foundMarks !== null && !marksByUnit.has(num)) {
        marksByUnit.set(num, foundMarks);
        unitWeightages.push({
          unitTitle: `Unit ${num}: ${cleanTitle}`,
          marks: foundMarks,
          pageReference: `p. ${pages[0].pageNumber}`,
        });
      }
    }
  }

  // Parse Unit 1..10 detailed pages
  const chapters: ExtractedChapterSpec[] = [];
  let active: {
    num: number;
    title: string;
    lines: string[];
    pages: number[];
  } | null = null;

  const flush = () => {
    if (!active) return;
    const title = titleByUnit.get(active.num) || active.title;
    const marks = marksByUnit.get(active.num) ?? null;
    chapters.push(
      makeChapter({
        subjectId: "physical_education",
        unitCode: `Unit ${active.num}`,
        unitTitle: title,
        chapterNumber: active.num,
        chapterTitle: title,
        rawTopicLines: active.lines,
        officialWeightage: marks,
        weightageNote:
          marks !== null ? `Official CBSE Unit ${active.num} marks: ${marks}` : undefined,
        practicalRequirements: practicals,
        assessmentComponents: ["Theory 70 Marks", "Practical 30 Marks"],
        prescribedBooks,
        pageNumbers: active.pages,
        sourceUrl,
        documentHash,
      })
    );
    active = null;
  };

  for (const p of pages.slice(1)) {
    const lines = p.text.split("\n").map(normalizePdfTextLine);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^(Guidelines\s+for\s+Internal|PRACTICAL\s*\(LAB\))/i.test(line)) {
        flush();
        return { unitWeightages, chapters };
      }
      // Handles both "Unit 1 Title" and "Unit \n 1 \n Title"
      if (/^Unit$/i.test(line) && /^\d{1,2}$/.test(lines[i + 1] ?? "")) {
        flush();
        const num = Number(lines[i + 1]);
        const title = titleByUnit.get(num) || lines[i + 2] || `Unit ${num}`;
        active = { num, title, lines: [], pages: [p.pageNumber] };
        i += 2;
        continue;
      }
      const inlineM = /^Unit\s+(\d{1,2})\s+(.+)$/i.exec(line);
      if (inlineM && !/^\d{2}$/.test(inlineM[2])) {
        flush();
        const num = Number(inlineM[1]);
        active = {
          num,
          title: titleByUnit.get(num) || inlineM[2].trim(),
          lines: [],
          pages: [p.pageNumber],
        };
        continue;
      }
      if (active && line.length > 2 && !/^(UnitNo\.|Unit Name|Learning|Suggested|Class XII)/i.test(line)) {
        active.lines.push(line);
        if (!active.pages.includes(p.pageNumber)) active.pages.push(p.pageNumber);
      }
    }
  }
  flush();

  // If detailed pages didn't split cleanly, populate from overview marks table cleanly
  if (chapters.length === 0 && titleByUnit.size > 0) {
    for (const [num, title] of titleByUnit.entries()) {
      chapters.push(
        makeChapter({
          subjectId: "physical_education",
          unitCode: `Unit ${num}`,
          unitTitle: title,
          chapterNumber: num,
          chapterTitle: title,
          rawTopicLines: [`Core unit ${num}: ${title}`],
          officialWeightage: marksByUnit.get(num) ?? null,
          practicalRequirements: practicals,
          assessmentComponents: ["Theory 70 Marks", "Practical 30 Marks"],
          prescribedBooks,
          pageNumbers: [pages[0]?.pageNumber ?? 13],
          sourceUrl,
          documentHash,
          confidence: "medium",
        })
      );
    }
  }

  return { unitWeightages, chapters };
}

function genericFallbackParse(
  subjectId: SubjectId,
  pages: ExtractedPdfPage[],
  sourceUrl: string,
  documentHash: string,
  prescribedBooks: string[],
  practicals: string[]
): ExtractedChapterSpec[] {
  const chapters: ExtractedChapterSpec[] = [];
  let active: { code: string; title: string; num: number; lines: string[]; pages: number[] } | null = null;
  let counter = 1;

  const flush = () => {
    if (!active) return;
    chapters.push(
      makeChapter({
        subjectId,
        unitCode: active.code,
        unitTitle: active.title,
        chapterNumber: active.num,
        chapterTitle: active.title,
        rawTopicLines: active.lines,
        officialWeightage: null,
        practicalRequirements: practicals,
        assessmentComponents: [`Theory ${EXPECTED_THEORY_MARKS[subjectId]} Marks`],
        prescribedBooks,
        pageNumbers: active.pages,
        sourceUrl,
        documentHash,
        confidence: "medium",
      })
    );
    active = null;
  };

  for (const p of pages) {
    for (const line of p.text.split("\n").map(normalizePdfTextLine)) {
      const m = /^(?:Unit|Chapter)[\s–-]*(\d+|[IVX]+)\s*[:.]\s*(.+)$/i.exec(line);
      if (m) {
        flush();
        active = {
          code: `Unit ${m[1]}`,
          title: m[2].trim(),
          num: counter++,
          lines: [],
          pages: [p.pageNumber],
        };
      } else if (active && line.length > 3) {
        active.lines.push(line);
        if (!active.pages.includes(p.pageNumber)) active.pages.push(p.pageNumber);
      }
    }
  }
  flush();
  return chapters;
}

/**
 * Main curriculum extraction pipeline:
 * Raw PDF pages -> Class XII Selection -> Normalize -> Subject-Specific Extraction -> Validation.
 */
export function extractSubjectSyllabusFromPages(params: {
  subjectId: SubjectId;
  pages: ExtractedPdfPage[];
  sourceUrl: string;
  documentHash: string;
  etag?: string;
  lastModified?: string;
  fallbackAcademicYear?: string;
}): ExtractedSubjectSyllabus {
  const warnings: string[] = [];
  const allPages = params.pages;
  if (allPages.length === 0) {
    return {
      subjectId: params.subjectId,
      subjectCode: SUBJECT_CODE_BY_ID[params.subjectId],
      subjectName: SUBJECT_NAMES[params.subjectId],
      academicYear: params.fallbackAcademicYear ?? "CBSE 2026–27",
      sourceUrl: params.sourceUrl,
      documentHash: params.documentHash,
      etag: params.etag,
      lastModified: params.lastModified,
      totalTheoryMarks: null,
      totalPracticalMarks: null,
      unitWeightages: [],
      chapters: [],
      practicalSummary: [],
      assessmentDesign: [],
      prescribedBooks: [],
      learningOutcomes: [],
      extractionWarnings: ["No PDF pages could be extracted from official document."],
      extractionReliable: false,
      extractedAt: new Date().toISOString(),
    };
  }

  const class12Pages = selectClass12Pages(allPages, params.subjectId);
  const academicYear = extractAcademicYearFromPages(
    class12Pages,
    params.fallbackAcademicYear ?? "CBSE 2026–27"
  );
  const prescribedBooks = extractPrescribedBooks(class12Pages);
  const practicalSummary = extractPracticalSummary(class12Pages);

  let unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }> = [];
  let chapters: ExtractedChapterSpec[] = [];
  let learningOutcomes: string[] = [];

  if (params.subjectId === "physics") {
    const out = parsePhysicsClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
  } else if (params.subjectId === "chemistry") {
    const out = parseChemistryClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
  } else if (params.subjectId === "mathematics") {
    const out = parseMathematicsClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
  } else if (params.subjectId === "computer_science") {
    const out = parseComputerScienceClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
    learningOutcomes = out.learningOutcomes;
  } else if (params.subjectId === "english") {
    const out = parseEnglishCoreClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
  } else if (params.subjectId === "physical_education") {
    const out = parsePhysicalEducationClass12(
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    unitWeightages = out.unitWeightages;
    chapters = out.chapters;
  }

  if (chapters.length === 0) {
    chapters = genericFallbackParse(
      params.subjectId,
      class12Pages,
      params.sourceUrl,
      params.documentHash,
      prescribedBooks,
      practicalSummary
    );
    if (chapters.length > 0) {
      warnings.push(
        "Primary subject layout did not match; generic unit extractor was used (requires approval)."
      );
    }
  }

  const reliable =
    chapters.length >= 2 &&
    warnings.length === 0 &&
    chapters.every((c) => c.extractionConfidence === "high");

  if (!reliable && warnings.length === 0) {
    warnings.push(
      `Low extraction yield (${chapters.length} chapters extracted); flagged for manual review rather than guessing.`
    );
  }

  const expectedTheory = EXPECTED_THEORY_MARKS[params.subjectId];
  return {
    subjectId: params.subjectId,
    subjectCode: SUBJECT_CODE_BY_ID[params.subjectId],
    subjectName: SUBJECT_NAMES[params.subjectId],
    academicYear,
    sourceUrl: params.sourceUrl,
    documentHash: params.documentHash,
    etag: params.etag,
    lastModified: params.lastModified,
    totalTheoryMarks: expectedTheory,
    totalPracticalMarks: 100 - expectedTheory,
    unitWeightages,
    chapters,
    practicalSummary,
    assessmentDesign: [
      `Theory ${expectedTheory} Marks`,
      `${expectedTheory === 80 ? "Internal Assessment" : "Practical / Project"} ${100 - expectedTheory} Marks`,
    ],
    prescribedBooks,
    learningOutcomes,
    extractionWarnings: warnings,
    extractionReliable: reliable,
    extractedAt: new Date().toISOString(),
  };
}
