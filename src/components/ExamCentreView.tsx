import React from "react";
import type {
  AssessmentResultRecord,
  ChapterRecord,
  SubjectRecord,
} from "../types";
import { PyqCentreView } from "./exams/pyq/PyqCentreView";

interface ExamCentreViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  assessmentResults: AssessmentResultRecord[];
}

/**
 * Lazy-loaded Exam Centre container.
 * Currently houses P5.7 (Verified PYQ Centre).
 * Future P5 modules (Weekly Tests, Board Simulator, Performance Analytics)
 * will plug in here without adding extra top-level navigation items.
 */
export const ExamCentreView: React.FC<ExamCentreViewProps> = ({
  subjects,
  chapters,
  assessmentResults,
}) => {
  return (
    <PyqCentreView
      subjects={subjects}
      chapters={chapters}
      assessmentResults={assessmentResults}
    />
  );
};
