import React from "react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import type {
  ChapterRecord,
  PrerequisiteUnlockRecord,
  QuestionRecord,
  SubjectRecord,
} from "../../types";
import { PrerequisiteAssessment } from "../PrerequisiteAssessment";

interface ChapterDependencyEditorProps {
  chapterId: string | null;
  chapters: ChapterRecord[];
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  storedQuestions: QuestionRecord[];
  unlocks: PrerequisiteUnlockRecord[];
  onClose: () => void;
}

export const ChapterDependencyEditor: React.FC<
  ChapterDependencyEditorProps
> = ({
  chapterId,
  chapters,
  snapshot,
  subjects,
  storedQuestions,
  unlocks,
  onClose,
}) => {
  if (!chapterId) return null;
  const targetCh = chapters.find((c) => c.id === chapterId);
  const evalItem = targetCh ? snapshot.prerequisiteMap.get(targetCh.id) : null;
  if (!targetCh || !evalItem) return null;

  return (
    <PrerequisiteAssessment
      chapter={targetCh}
      prereqEval={evalItem}
      subjects={subjects}
      storedQuestions={storedQuestions}
      unlocks={unlocks}
      onClose={onClose}
      onUnlocked={onClose}
    />
  );
};
