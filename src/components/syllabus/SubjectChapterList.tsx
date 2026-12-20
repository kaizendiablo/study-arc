import React from "react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import { getSubjectById } from "../../data/curriculum";
import type { ChapterRecord, MissionRecord, SubjectRecord } from "../../types";
import { ChapterDetailPanel } from "./ChapterDetailPanel";

interface SubjectChapterListProps {
  chapters: ChapterRecord[];
  subjects: SubjectRecord[];
  missionsByChapter: Map<string, MissionRecord[]>;
  snapshot: CentralAcademicSnapshot;
  onResetFilters: () => void;
  onOpenAddForm: () => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onOpenDiagnostic: (chapterId: string) => void;
}

export const SubjectChapterList: React.FC<SubjectChapterListProps> = ({
  chapters,
  subjects,
  missionsByChapter,
  snapshot,
  onResetFilters,
  onOpenAddForm,
  onStartFocusOnChapter,
  onPracticeChapter,
  onOpenDiagnostic,
}) => {
  if (chapters.length === 0) {
    return (
      <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-10 text-center space-y-3">
        <p className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          No matching chapters found
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Add a chapter for this subject or reset your active filters.
        </p>
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Reset Filters
          </button>
          <button
            type="button"
            onClick={onOpenAddForm}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
          >
            Add Chapter
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {chapters.map((chapter) => (
        <ChapterDetailPanel
          key={chapter.id}
          chapter={chapter}
          subject={getSubjectById(chapter.subjectId, subjects)}
          missions={missionsByChapter.get(chapter.id) ?? []}
          masteryEv={snapshot.masteryMap.get(chapter.id)}
          prereqEval={snapshot.prerequisiteMap.get(chapter.id)}
          smartRec={snapshot.recommendationMap.get(chapter.id)}
          onStartFocusOnChapter={onStartFocusOnChapter}
          onPracticeChapter={onPracticeChapter}
          onOpenDiagnostic={onOpenDiagnostic}
        />
      ))}
    </div>
  );
};
