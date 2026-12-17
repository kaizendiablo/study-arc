import React, { useMemo, useState } from "react";
import {
  Check,
  Edit3,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  ChapterStatus,
  MissionRecord,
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

interface SyllabusViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  missions: MissionRecord[];
  selectedSubject: SubjectId | "all";
  onSelectSubject: (subject: SubjectId | "all") => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
}

type StatusFilter = "all" | ChapterStatus;

const STATUS_OPTIONS: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

export const SyllabusView: React.FC<SyllabusViewProps> = ({
  subjects,
  chapters,
  missions,
  selectedSubject,
  onSelectSubject,
  onStartFocusOnChapter,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Add Chapter form state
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

  const missionsByChapter = useMemo(() => {
    const map = new Map<string, MissionRecord[]>();
    for (const m of missions) {
      const list = map.get(m.chapterId) ?? [];
      list.push(m);
      map.set(m.chapterId, list);
    }
    return map;
  }, [missions]);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...chapters]
      .sort((a, b) => a.order - b.order)
      .filter((ch) => {
        if (selectedSubject !== "all" && ch.subjectId !== selectedSubject) {
          return false;
        }
        if (statusFilter !== "all" && ch.status !== statusFilter) {
          return false;
        }
        if (q) {
          const hay = `${ch.title} ${ch.unit} ${ch.notes} ${ch.keyTopics.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [chapters, selectedSubject, statusFilter, searchQuery]);

  const activeSubjectStats =
    selectedSubject === "all"
      ? null
      : getSubjectProgressStats(selectedSubject, chapters);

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
      {/* Syllabus Manager Controls Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Syllabus Manager · {ACADEMIC_YEAR}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Placeholder slots are shown until you add or edit verified CBSE 2026–27 chapters
              {activeSubjectStats
                ? ` · ${activeSubjectStats.percent}% subject completion`
                : ""}
            </p>
          </div>

          <button
            type="button"
            onClick={handleOpenAddForm}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Chapter</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectSubject("all")}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedSubject === "all"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            All Subjects
          </button>
          {subjects.map((subj) => {
            const stats = getSubjectProgressStats(subj.id, chapters);
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => onSelectSubject(subj.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  selectedSubject === subj.id
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                {subj.shortName}{" "}
                <span className="font-mono tabular-nums opacity-75">
                  {stats.percent}%
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chapters, units, or notes..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
            {(["all", ...STATUS_OPTIONS] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === status
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {status === "all" ? "All" : status}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add Chapter Form */}
      {showAddForm ? (
        <form
          onSubmit={handleCreateChapter}
          className="bg-white dark:bg-slate-900 border border-teal-600/40 dark:border-teal-500/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add Chapter ({ACADEMIC_YEAR})
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              aria-label="Close add chapter form"
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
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
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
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
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Initial Status
              </label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Chapter Title
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Enter verified chapter title"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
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
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          {formError ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
          ) : null}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white"
            >
              Save Chapter
            </button>
          </div>
        </form>
      ) : null}

      {/* Chapter List */}
      {filteredChapters.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No matching chapters found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Add a chapter for this subject or reset your filters.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setStatusFilter("all");
              onSelectSubject("all");
            }}
            className="mt-2 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredChapters.map((chapter) => {
            const subj = getSubjectById(chapter.subjectId, subjects);
            const chMissions = missionsByChapter.get(chapter.id) ?? [];
            const isEditing = editingId === chapter.id;

            return (
              <article
                key={chapter.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">
                          Chapter Title
                        </label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">
                          Unit Label
                        </label>
                        <input
                          type="text"
                          value={editUnit}
                          onChange={(e) => setEditUnit(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className="block text-xs text-slate-500 mb-1">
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
                          className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs text-slate-500 mb-1 font-mono tabular-nums">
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
                          className="w-full accent-teal-700"
                        />
                      </div>

                      <div>
                        <label className="block text-xs text-slate-500 mb-1">
                          Notes
                        </label>
                        <input
                          type="text"
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(chapter.id)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white"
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
                          <span className={`font-semibold ${subj.accentTextClass}`}>
                            {subj.name} ({subj.code})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{chapter.unit}</span>
                          <span aria-hidden="true">·</span>
                          <span>{chapter.academicYear}</span>
                          {chapter.isPlaceholder ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                Placeholder
                              </span>
                            </>
                          ) : null}
                        </div>
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {chapter.title}
                        </h3>
                        {chapter.notes ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {chapter.notes}
                          </p>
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
                          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg">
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
                          onClick={() => onStartFocusOnChapter(chapter)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Focus</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => startEditing(chapter)}
                          aria-label={`Edit ${chapter.title}`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => deleteChapter(chapter.id)}
                          aria-label={`Delete ${chapter.title}`}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Progress bar */}
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-200"
                        style={{ width: `${chapter.progressPercent}%` }}
                      />
                    </div>

                    {/* Chapter Study Missions */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                      {chMissions.map((mission) => (
                        <button
                          key={mission.id}
                          type="button"
                          onClick={() => toggleMission(mission.id)}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors ${
                            mission.completed
                              ? "bg-teal-50/70 dark:bg-teal-950/30 border-teal-600/40 dark:border-teal-500/40 text-slate-900 dark:text-slate-100"
                              : "bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                mission.completed
                                  ? "bg-teal-700 border-teal-700 text-white"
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
                                ? "text-teal-700 dark:text-teal-400"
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
    </div>
  );
};
