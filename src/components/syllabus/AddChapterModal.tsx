import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { ACADEMIC_YEAR } from "../../data/curriculum";
import { createChapter } from "../../db/studyArcDb";
import type { ChapterStatus, SubjectId, SubjectRecord } from "../../types";
import { STATUS_OPTIONS } from "./shared";

interface AddChapterModalProps {
  subjects: SubjectRecord[];
  defaultSubjectId: SubjectId;
  onClose: () => void;
}

export const AddChapterModal: React.FC<AddChapterModalProps> = ({
  subjects,
  defaultSubjectId,
  onClose,
}) => {
  const [newSubjectId, setNewSubjectId] =
    useState<SubjectId>(defaultSubjectId);
  const [newUnit, setNewUnit] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newStatus, setNewStatus] = useState<ChapterStatus>("Not Started");
  const [newNotes, setNewNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-chapter-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      onClick={onClose}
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
              Creates a verified chapter with three linked study missions in
              IndexedDB
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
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
          <p className="text-xs text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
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
  );
};
