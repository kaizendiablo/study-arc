import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/studyArcDb";
import type { PyqPaperRecord, QuestionRecord } from "../types";

const EMPTY_PYQ_PAPERS: PyqPaperRecord[] = [];
const EMPTY_QUESTIONS: QuestionRecord[] = [];

/**
 * Subscribes to `pyqPapers` and `questions` only while Exam Centre / PYQ Centre
 * is mounted, keeping root App subscriptions lightweight.
 * Uses `.toArray()` + in-memory sort so records with missing/legacy index values
 * are never silently skipped by IndexedDB key-range queries.
 */
export function usePyqCentreData(): {
  papers: PyqPaperRecord[];
  questions: QuestionRecord[];
  isLoaded: boolean;
} {
  const papersRaw = useLiveQuery(
    () =>
      db.pyqPapers
        .toArray()
        .then((rows) =>
          rows.sort((a, b) => {
            const aYear = Number(a.year) || 0;
            const bYear = Number(b.year) || 0;
            if (aYear !== bYear) return bYear - aYear;
            return (b.createdAt ?? "").localeCompare(a.createdAt ?? "");
          })
        ),
    []
  );

  const questionsRaw = useLiveQuery(
    () =>
      db.questions
        .toArray()
        .then((rows) =>
          rows.sort((a, b) =>
            (b.createdAt ?? "").localeCompare(a.createdAt ?? "")
          )
        ),
    []
  );

  return {
    papers: papersRaw ?? EMPTY_PYQ_PAPERS,
    questions: questionsRaw ?? EMPTY_QUESTIONS,
    isLoaded: papersRaw !== undefined && questionsRaw !== undefined,
  };
}
