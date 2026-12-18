import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleDashed,
  Compass,
  Crown,
  Edit3,
  Lock,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Unlock,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, getSubjectById } from "../data/curriculum";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import type {
  AdaptiveChapterState,
  ChapterRecord,
  ChapterStatus,
  MissionRecord,
  PracticeLogRecord,
  PrerequisiteUnlockRecord,
  QuestionRecord,
  RevisionItemRecord,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
} from "../types";
import {
  createChapter,
  deleteChapter,
  toggleMission,
  updateChapter,
} from "../db/studyArcDb";
import { getSubjectProgressStats } from "../utils/gamification";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { PrerequisiteAssessment } from "./PrerequisiteAssessment";
import { WeakChaptersPanel } from "./WeakChaptersPanel";

interface SyllabusViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  missions: MissionRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  questions: QuestionRecord[];
  unlocks: PrerequisiteUnlockRecord[];
  selectedSubject: SubjectId | "all";
  onSelectSubject: (subject: SubjectId | "all") => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
}

type StatusFilter = "all" | ChapterStatus;

const STATUS_OPTIONS: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

function renderStatusIndicator(status: ChapterStatus) {
  switch (status) {
    case "Mastered":
      return {
        icon: Crown,
        textClass: "text-amber-600 dark:text-amber-400",
      };
    case "Practised":
      return {
        icon: CheckCircle2,
        textClass: "text-sky-600 dark:text-sky-400",
      };
    case "Learning":
      return {
        icon: Compass,
        textClass: "text-violet-600 dark:text-violet-400",
      };
    case "Not Started":
      return {
        icon: CircleDashed,
        textClass: "text-slate-500 dark:text-slate-400",
      };
  }
}

function renderAdaptiveBadgeClass(state: AdaptiveChapterState): string {
  switch (state) {
    case "Locked":
      return "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30";
    case "Mastered":
      return "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30";
    case "Revision Due":
      return "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30";
    case "Practising":
      return "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30";
    case "Learning":
      return "text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/30";
    case "Available":
    default:
      return "text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-500/25";
  }
}

export const SyllabusView: React.FC<SyllabusViewProps> = ({
  snapshot,
  subjects,
  chapters,
  missions,
  sessions,
  revisions,
  practiceLogs,
  questions,
  unlocks,
  selectedSubject,
  onSelectSubject,
  onStartFocusOnChapter,
  onPracticeChapter,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [diagnosticChapterId, setDiagnosticChapterId] = useState<string | null>(
    null
  );

  // Add Chapter modal form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newSubjectId, setNewSubjectId] = useState<SubjectId>(
    selectedSubject === "all" ? "physics" : selectedSubject
  );
  const [newUnit, setNewUnit] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newStatus, setNewStatus] = useState<ChapterStatus>("Not Started");
  const [newNotes, setNewNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Inline Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editStatus, setEditStatus] = useState<ChapterStatus>("Not Started");
  const [editPercent, setEditPercent] = useState<number>(0);
  const [editNotes, setEditNotes] = useState("");

  useEffect(() => {
    if (!showAddForm) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowAddForm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showAddForm]);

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
        const hay = `${ch.title} ${ch.unit} ${ch.notes} ${ch.keyTopics.join(" ")}`.toLowerCase();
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

  const handleOpenAddForm = () => {
    setNewSubjectId(selectedSubject === "all" ? "physics" : selectedSubject);
    setNewUnit("");
    setNewTitle("");
    setNewStatus("Not Started");
    setNewNotes("");
    setFormError(null);
    setShowAddForm(true);
  };

  const handleCreateChapter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      setFormError("Please enter a chapter title.");
      return;
    }
    await createChapter({
      subjectId: newSubjectId,
      unit: newUnit.trim() || "Unit 01",
      title: newTitle.trim(),
      status: newStatus,
      notes: newNotes.trim(),
    });
    setShowAddForm(false);
    setNewTitle("");
    setNewUnit("");
    setNewNotes("");
    setFormError(null);
  };

  const startEditing = (chapter: ChapterRecord) => {
    setEditingId(chapter.id);
    setEditTitle(chapter.title);
    setEditUnit(chapter.unit);
    setEditStatus(chapter.status);
    setEditPercent(chapter.progressPercent);
    setEditNotes(chapter.notes);
  };

  const handleSaveEdit = async (chapterId: string) => {
    if (!editTitle.trim()) return;
    await updateChapter(chapterId, {
      title: editTitle.trim(),
      unit: editUnit.trim() || "Unit 01",
      progressPercent: editPercent,
      notes: editNotes,
      isPlaceholder: false,
    });
    setEditingId(null);
  };

  const handleQuickStatusChange = async (
    chapterId: string,
    status: ChapterStatus
  ) => {
    await updateChapter(chapterId, { status });
  };

  const handleQuickPercentChange = async (chapterId: string, pct: number) => {
    await updateChapter(chapterId, { progressPercent: pct });
  };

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
              Placeholder slots remain marked until you edit or add verified CBSE 2026–27 chapters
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
                {showArchived ? "Hide Archived" : `Show Archived (${archivedCount})`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleOpenAddForm}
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

      {/* Chapter List */}
      {filteredChapters.length === 0 ? (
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
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                onSelectSubject("all");
              }}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Reset Filters
            </button>
            <button
              type="button"
              onClick={handleOpenAddForm}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors whitespace-nowrap"
            >
              Add Chapter
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredChapters.map((chapter) => {
            const subj = getSubjectById(chapter.subjectId, subjects);
            const theme = getSubjectVisualTheme(chapter.subjectId);
            const chMissions = missionsByChapter.get(chapter.id) ?? [];
            const isEditing = editingId === chapter.id;
            const statusMeta = renderStatusIndicator(chapter.status);
            const StatusIcon = statusMeta.icon;
            const masteryEv = snapshot.masteryMap.get(chapter.id);
            const prereqEval = snapshot.prerequisiteMap.get(chapter.id);
            const smartRec = snapshot.recommendationMap.get(chapter.id);

            return (
              <article
                key={chapter.id}
                className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-5 space-y-4 transition-colors"
              >
                {isEditing ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Chapter Title
                        </label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Unit Label
                        </label>
                        <input
                          type="text"
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Status
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) => {
                            const st = e.target.value as ChapterStatus;
                            setEditStatus(st);
                            if (st === "Not Started") setEditPercent(0);
                            else if (st === "Learning") setEditPercent(33);
                            else if (st === "Practised") setEditPercent(67);
                            else setEditPercent(100);
                          }}
                          className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 font-mono tabular-nums">
                          Completion: {editPercent}%
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={editPercent}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setEditPercent(val);
                            if (val === 0) setEditStatus("Not Started");
                            else if (val < 50) setEditStatus("Learning");
                            else if (val < 100) setEditStatus("Practised");
                            else setEditStatus("Mastered");
                          }}
                          className="w-full accent-sky-500"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                          Notes
                        </label>
                        <input
                          type="text"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(chapter.id)}
                        className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${theme.textClass}`}>
                            {subj.name} ({subj.code})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{chapter.unit}</span>
                          <span aria-hidden="true">·</span>
                          <span>{chapter.academicYear}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`inline-flex items-center gap-1 font-medium ${statusMeta.textClass}`}
                          >
                            <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>{chapter.status}</span>
                          </span>
                          {chapter.archived ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-500 dark:text-slate-400 font-medium">
                                Archived
                              </span>
                            </>
                          ) : chapter.originType === "official_cbse" ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                Official CBSE
                                {chapter.sourcePageReference
                                  ? ` (${chapter.sourcePageReference})`
                                  : ""}
                              </span>
                            </>
                          ) : chapter.originType === "user_added" ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-sky-600 dark:text-sky-400 font-medium">
                                User Added
                              </span>
                            </>
                          ) : chapter.isPlaceholder ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-600 dark:text-amber-400 font-medium">
                                Placeholder
                              </span>
                            </>
                          ) : null}
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50 flex flex-wrap items-center gap-2">
                          <span>{chapter.title}</span>
                          {masteryEv ? (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border ${renderAdaptiveBadgeClass(
                                masteryEv.adaptiveState
                              )}`}
                            >
                              {masteryEv.adaptiveState === "Locked" ? (
                                <Lock className="w-3 h-3" />
                              ) : null}
                              <span>{masteryEv.adaptiveState}</span>
                            </span>
                          ) : null}
                        </h3>
                        {chapter.notes ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {chapter.notes}
                          </p>
                        ) : null}
                        {masteryEv ? (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>
                              Mastery:{" "}
                              <strong className="text-slate-800 dark:text-slate-200">
                                {masteryEv.masteryScore !== null
                                  ? `${masteryEv.masteryScore}% (${masteryEv.confidence})`
                                  : "Not enough mastery data"}
                              </strong>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {chapter.weightageVerified
                                ? `Verified weightage: ${chapter.marksWeight}m`
                                : masteryEv.importanceLabel}
                            </span>
                            {masteryEv.uncorrectedMistakeCount > 0 ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-rose-600 dark:text-rose-400">
                                  {masteryEv.uncorrectedMistakeCount} open mistake
                                  {masteryEv.uncorrectedMistakeCount === 1 ? "" : "s"}
                                </span>
                              </>
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Status for ${chapter.title}`}
                          value={chapter.status}
                          onChange={(e) =>
                            handleQuickStatusChange(
                              chapter.id,
                              e.target.value as ChapterStatus
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700/90 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700/90 rounded-lg">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            aria-label={`Completion percent for ${chapter.title}`}
                            value={chapter.progressPercent}
                            onChange={(e) =>
                              handleQuickPercentChange(
                                chapter.id,
                                Number(e.target.value)
                              )
                            }
                            className="w-11 text-right font-mono tabular-nums text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                          />
                          <span className="font-mono text-xs text-slate-500">%</span>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onPracticeChapter(
                              chapter,
                              smartRec?.topicsRequiringAttention[0]
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-600/90 hover:bg-violet-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Practise</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onStartFocusOnChapter(chapter)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Focus</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => startEditing(chapter)}
                          aria-label={`Edit ${chapter.title}`}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteChapter(chapter.id)}
                          aria-label={`Delete ${chapter.title}`}
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 active:scale-[0.98] transition-all"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Animated Chapter Progress Bar */}
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full bg-gradient-to-r ${theme.barGradientClass} transition-[width] duration-500 ease-out`}
                        style={{ width: `${chapter.progressPercent}%` }}
                      />
                    </div>

                    {/* Prerequisite Lock or Unverified Notice & Smart Recommendation */}
                    {prereqEval && (prereqEval.isLocked || prereqEval.overridden || prereqEval.hasUnverifiedDependencies) ? (
                      <div
                        className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                          prereqEval.isLocked
                            ? "bg-amber-500/8 border-amber-500/35 text-amber-800 dark:text-amber-200"
                            : prereqEval.overridden
                              ? "bg-violet-500/8 border-violet-500/30 text-violet-800 dark:text-violet-200"
                              : "bg-slate-50 dark:bg-[#080D1B] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {prereqEval.isLocked ? (
                            <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                          ) : prereqEval.overridden ? (
                            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-violet-500" />
                          ) : (
                            <Unlock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
                          )}
                          <div className="space-y-0.5 min-w-0">
                            {prereqEval.isLocked ? (
                              <>
                                <div className="font-semibold">
                                  Prerequisite Locked ({prereqEval.missingRequirements.length} missing)
                                </div>
                                <div className="text-[11px] opacity-90">
                                  Requires:{" "}
                                  {prereqEval.missingRequirements
                                    .map(
                                      (m) =>
                                        `${m.prerequisiteChapter?.title ?? "Prerequisite"} (${m.dependency.requiredConcept})`
                                    )
                                    .join(" · ")}
                                </div>
                              </>
                            ) : prereqEval.overridden ? (
                              <div>
                                Manual Override Active — prerequisite remains unmastered. Diagnostic test still available.
                              </div>
                            ) : (
                              <div>
                                Suggested prerequisite linked (unverified placeholder — auto-lock disabled).
                              </div>
                            )}
                          </div>
                        </div>

                        {prereqEval.hasDependencies ? (
                          <button
                            type="button"
                            onClick={() => setDiagnosticChapterId(chapter.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
                          >
                            <span>
                              {prereqEval.isLocked
                                ? "Diagnostic / Override"
                                : "Prerequisite Details"}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    {smartRec ? (
                      <div className="px-3 py-2 rounded-xl bg-slate-50/80 dark:bg-[#080D1B]/75 border border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                        <span>
                          <strong className="text-sky-700 dark:text-sky-400">
                            Next Action:
                          </strong>{" "}
                          {smartRec.nextActionLabel} · {smartRec.recommendedQuestionCount} Qs (
                          {smartRec.recommendedDifficulty} · {smartRec.recommendedQuestionType})
                        </span>
                        {smartRec.topicsRequiringAttention.length > 0 ? (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            Focus topics: {smartRec.topicsRequiringAttention.slice(0, 2).join(", ")}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {/* Chapter Study Missions */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      {chMissions.map((mission) => (
                        <button
                          key={mission.id}
                          type="button"
                          onClick={() => toggleMission(mission.id)}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left active:scale-[0.99] transition-all ${
                            mission.completed
                              ? "bg-sky-500/10 dark:bg-sky-400/10 border-sky-500/45 dark:border-sky-400/40 text-slate-900 dark:text-slate-50"
                              : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800/90 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                mission.completed
                                  ? "bg-sky-600 border-sky-600 text-white"
                                  : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                              }`}
                            >
                              {mission.completed ? (
                                <Check className="w-3 h-3 stroke-[2.5]" />
                              ) : null}
                            </span>
                            <span className="text-xs font-medium truncate">
                              {mission.title}
                            </span>
                          </div>
                          <span
                            className={`font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                              mission.completed
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-slate-500 dark:text-slate-400"
                            }`}
                          >
                            +{mission.xp} XP
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Weak Chapter Performance & Practice Score Logger */}
      <WeakChaptersPanel
        subjects={subjects}
        chapters={subjectScopedChapters}
        sessions={sessions}
        revisions={revisions}
        practiceLogs={practiceLogs}
        onStartFocusOnChapter={onStartFocusOnChapter}
      />

      {/* Add Chapter Modal Dialog */}
      {showAddForm ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-chapter-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setShowAddForm(false)}
        >
          <form
            onSubmit={handleCreateChapter}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-enter w-full max-w-xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3
                  id="add-chapter-modal-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
                >
                  Add Chapter ({ACADEMIC_YEAR})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Creates a verified chapter with three linked study missions in IndexedDB
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                aria-label="Close add chapter form"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject
                </label>
                <select
                  value={newSubjectId}
                  onChange={(e) => setNewSubjectId(e.target.value as SubjectId)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Unit Label
                </label>
                <input
                  type="text"
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value)}
                  placeholder="e.g., Unit I"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Initial Status
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Chapter Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Enter verified chapter title"
                  autoFocus
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Key topics or NCERT chapter reference"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            {formError ? (
              <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all"
              >
                Save Chapter
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Prerequisite Diagnostic & Override Modal */}
      {(() => {
        if (!diagnosticChapterId) return null;
        const targetCh = chapters.find((c) => c.id === diagnosticChapterId);
        const evalItem = targetCh ? snapshot.prerequisiteMap.get(targetCh.id) : null;
        if (!targetCh || !evalItem) return null;
        return (
          <PrerequisiteAssessment
            chapter={targetCh}
            prereqEval={evalItem}
            subjects={subjects}
            storedQuestions={questions}
            unlocks={unlocks}
            onClose={() => setDiagnosticChapterId(null)}
            onUnlocked={() => setDiagnosticChapterId(null)}
          />
        );
      })()}
    </div>
  );
};
