import type { ChapterRecord, SubjectId, SubjectRecord } from "../types";

export const ACADEMIC_YEAR = "CBSE 2026–27";

export const SUBJECTS: SubjectRecord[] = [
  {
    id: "physics",
    code: "042",
    name: "Physics",
    shortName: "Physics",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 70,
    practicalMarks: 30,
    order: 1,
    accentHex: "#0284C7",
    accentTextClass: "text-sky-700 dark:text-sky-400",
    accentBgClass: "bg-sky-600",
    accentStrokeClass: "stroke-sky-600 dark:stroke-sky-400",
  },
  {
    id: "chemistry",
    code: "043",
    name: "Chemistry",
    shortName: "Chemistry",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 70,
    practicalMarks: 30,
    order: 2,
    accentHex: "#0F766E",
    accentTextClass: "text-teal-700 dark:text-teal-400",
    accentBgClass: "bg-teal-600",
    accentStrokeClass: "stroke-teal-600 dark:stroke-teal-400",
  },
  {
    id: "mathematics",
    code: "041",
    name: "Mathematics",
    shortName: "Maths",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 80,
    practicalMarks: 20,
    order: 3,
    accentHex: "#4338CA",
    accentTextClass: "text-indigo-700 dark:text-indigo-400",
    accentBgClass: "bg-indigo-600",
    accentStrokeClass: "stroke-indigo-600 dark:stroke-indigo-400",
  },
  {
    id: "computer_science",
    code: "083",
    name: "Computer Science",
    shortName: "Comp Sci",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 70,
    practicalMarks: 30,
    order: 4,
    accentHex: "#059669",
    accentTextClass: "text-emerald-700 dark:text-emerald-400",
    accentBgClass: "bg-emerald-600",
    accentStrokeClass: "stroke-emerald-600 dark:stroke-emerald-400",
  },
  {
    id: "english",
    code: "301",
    name: "English Core",
    shortName: "English",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 80,
    practicalMarks: 20,
    order: 5,
    accentHex: "#B45309",
    accentTextClass: "text-amber-700 dark:text-amber-400",
    accentBgClass: "bg-amber-600",
    accentStrokeClass: "stroke-amber-600 dark:stroke-amber-400",
  },
  {
    id: "physical_education",
    code: "048",
    name: "Physical Education",
    shortName: "Phys Ed",
    academicYear: ACADEMIC_YEAR,
    theoryMarks: 70,
    practicalMarks: 30,
    order: 6,
    accentHex: "#BE123C",
    accentTextClass: "text-rose-700 dark:text-rose-400",
    accentBgClass: "bg-rose-600",
    accentStrokeClass: "stroke-rose-600 dark:stroke-rose-400",
  },
];

/**
 * Placeholder chapter slots for CBSE 2026-27.
 * Official CBSE chapter lists are intentionally NOT invented here;
 * users can edit these placeholders or add verified chapters directly in Syllabus Manager.
 */
export function buildPlaceholderChapters(): ChapterRecord[] {
  const now = new Date().toISOString();
  const chapters: ChapterRecord[] = [];

  for (const subject of SUBJECTS) {
    chapters.push(
      {
        id: `${subject.id}-slot-1`,
        subjectId: subject.id,
        unit: "Placeholder Unit 01",
        title: `${subject.name} — Syllabus Chapter Slot 1 (Placeholder)`,
        status: "Not Started",
        progressPercent: 0,
        notes: "Replace this placeholder with your verified CBSE 2026–27 chapter.",
        marksWeight: 0,
        keyTopics: ["Awaiting verified CBSE 2026–27 syllabus"],
        isPlaceholder: true,
        academicYear: ACADEMIC_YEAR,
        order: 1,
        updatedAt: now,
      },
      {
        id: `${subject.id}-slot-2`,
        subjectId: subject.id,
        unit: "Placeholder Unit 02",
        title: `${subject.name} — Syllabus Chapter Slot 2 (Placeholder)`,
        status: "Not Started",
        progressPercent: 0,
        notes: "Replace this placeholder with your verified CBSE 2026–27 chapter.",
        marksWeight: 0,
        keyTopics: ["Awaiting verified CBSE 2026–27 syllabus"],
        isPlaceholder: true,
        academicYear: ACADEMIC_YEAR,
        order: 2,
        updatedAt: now,
      }
    );
  }

  return chapters;
}

export function getSubjectById(
  id: string,
  list: SubjectRecord[] = SUBJECTS
): SubjectRecord {
  return (list.find((s) => s.id === id) ?? SUBJECTS[0]) as SubjectRecord;
}

export function isValidSubjectId(id: string): id is SubjectId {
  return SUBJECTS.some((s) => s.id === id);
}
