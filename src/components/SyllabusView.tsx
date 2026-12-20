import React, { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { ACADEMIC_YEAR } from "../data/curriculum";
import { useMissions, useQuestionBank } from "../hooks/useScopedQueries";
import type {
  ChapterRecord,
  ChapterStatus,
  MissionRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  RevisionItemRecord,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
} from "../types";
import { getSubjectProgressStats } from "../utils/gamification";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { AddChapterModal } from "./syllabus/AddChapterModal";
import { ChapterDependencyEditor } from "./syllabus/ChapterDependencyEditor";
import { SubjectChapterList } from "./syllabus/SubjectChapterList";
import { STATUS_OPTIONS } from "./syllabus/shared";
import { WeakChaptersPanel } from "./WeakChaptersPanel";

interface SyllabusViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  unlocks: PrerequisiteUnlockRecord[];
  selectedSubject: SubjectId | "all";
  onSelectSubject: (subject: SubjectId | "all") => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
}

type StatusFilter = "all" | ChapterStatus;

export const SyllabusView: React.FC<SyllabusViewProps> = ({
  snapshot,
  subjects,
  chapters,
  sessions,
  revisions,
  practiceLogs,
  unlocks,
  selectedSubject,
  onSelectSubject,
  onStartFocusOnChapter,
  onPracticeChapter,
}) => {
  const missions = useMissions();
  const questions = useQuestionBank();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [diagnosticChapterId, setDiagnosticChapterId] = useState<string | null>(
    null
  );
  const [showAddForm, setShowAddForm] = useState(false);

  const missionsByChapter = useMemo(() => {
    const map = new Map<string, MissionRecord[]>();
    for (const m of missions) {
      const list = map.get(m.chapterId) ?? [];
      list.push(m);
      map.set(m.chapterId, list);
    }
    return map;
  }, [missions]);

  const archivedCount = useMemo(
    () =>
      chapters.filter(
        (ch) =>
          Boolean(ch.archived) &&
          (selectedSubject === "all" || ch.subjectId === selectedSubject)
      ).length,
    [chapters, selectedSubject]
  );

  const subjectScopedChapters = useMemo(() => {
    return [...chapters]
      .sort((a, b) => a.order - b.order)
      .filter(
        (ch) =>
          (showArchived || !ch.archived) &&
          (selectedSubject === "all" || ch.subjectId === selectedSubject)
      );
  }, [chapters, selectedSubject, showArchived]);

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      all: subjectScopedChapters.length,
      "Not Started": 0,
      Learning: 0,
      Practised: 0,
      Mastered: 0,
    };
    for (const ch of subjectScopedChapters) {
      counts[ch.status] += 1;
    }
    return counts;
  }, [subjectScopedChapters]);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return subjectScopedChapters.filter((ch) => {
      if (statusFilter !== "all" && ch.status !== statusFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${ch.title} ${ch.unit} ${ch.notes} ${ch.keyTopics.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [subjectScopedChapters, statusFilter, searchQuery]);

  const activeSubjectStats =
    selectedSubject === "all"
      ? null
      : getSubjectProgressStats(selectedSubject, chapters);

  const activeSubjectTheme =
    selectedSubject === "all" ? null : getSubjectVisualTheme(selectedSubject);

  return (
    <div className="space-y-6">
      {/* Syllabus Manager Command Bar */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Syllabus Manager · {ACADEMIC_YEAR}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Placeholder slots remain marked until you edit or add verified
              CBSE 2026–27 chapters
              {activeSubjectStats
                ? ` · ${activeSubjectStats.percent}% subject completion`
                : ""}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {archivedCount > 0 ? (
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {showArchived
                  ? "Hide Archived"
                  : `Show Archived (${archivedCount})`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Chapter</span>
            </button>
          </div>
        </div>

        {/* Active Subject Progress Bar when filtered to 1 subject */}
        {activeSubjectStats && activeSubjectTheme ? (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              <span>
                {activeSubjectStats.masteredChapters} of{" "}
                {activeSubjectStats.totalChapters} chapters mastered
              </span>
              <span className={`font-semibold ${activeSubjectTheme.textClass}`}>
                {activeSubjectStats.percent}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full bg-gradient-to-r ${activeSubjectTheme.barGradientClass} transition-[width] duration-500 ease-out`}
                style={{ width: `${activeSubjectStats.percent}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Subject Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectSubject("all")}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 active:scale-[0.98] ${
              selectedSubject === "all"
                ? "bg-sky-600 text-white shadow-xs"
                : "text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-900/70 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            }`}
          >
            All Subjects
          </button>
          {subjects.map((subj) => {
            const stats = getSubjectProgressStats(subj.id, chapters);
            const theme = getSubjectVisualTheme(subj.id);
            const isSelected = selectedSubject === subj.id;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => onSelectSubject(subj.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg transition-all whitespace-nowrap shrink-0 active:scale-[0.98] ${
                  isSelected
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-900/70 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-3 rounded-full ${theme.indicatorBgClass}`}
                />
                <span>{subj.shortName}</span>
                <span className="font-mono tabular-nums opacity-75">
                  {stats.percent}%
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Status Segmented Filter */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chapters, units, or notes..."
              className="w-full pl-9 pr-9 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800/90 rounded-lg self-start md:self-auto">
            {(["all", ...STATUS_OPTIONS] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === status
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {status === "all" ? "All" : status}{" "}
                <span className="font-mono tabular-nums opacity-70">
                  ({statusCounts[status]})
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <SubjectChapterList
        chapters={filteredChapters}
        subjects={subjects}
        missionsByChapter={missionsByChapter}
        snapshot={snapshot}
        onResetFilters={() => {
          setSearchQuery("");
          setStatusFilter("all");
          onSelectSubject("all");
        }}
        onOpenAddForm={() => setShowAddForm(true)}
        onStartFocusOnChapter={onStartFocusOnChapter}
        onPracticeChapter={onPracticeChapter}
        onOpenDiagnostic={setDiagnosticChapterId}
      />

      {/* Weak Chapter Performance & Practice Score Logger */}
      <WeakChaptersPanel
        subjects={subjects}
        chapters={subjectScopedChapters}
        sessions={sessions}
        revisions={revisions}
        practiceLogs={practiceLogs}
        onStartFocusOnChapter={onStartFocusOnChapter}
      />

      {showAddForm ? (
        <AddChapterModal
          subjects={subjects}
          defaultSubjectId={
            selectedSubject === "all" ? "physics" : selectedSubject
          }
          onClose={() => setShowAddForm(false)}
        />
      ) : null}

      <ChapterDependencyEditor
        chapterId={diagnosticChapterId}
        chapters={chapters}
        snapshot={snapshot}
        subjects={subjects}
        storedQuestions={questions}
        unlocks={unlocks}
        onClose={() => setDiagnosticChapterId(null)}
      />
    </div>
  );
};
