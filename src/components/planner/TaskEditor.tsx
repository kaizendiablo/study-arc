import React, { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import {
  createStudyTask,
  isValidIsoCalendarDate,
  updateStudyTask,
} from "../../db/studyArcDb";
import type {
  ChapterRecord,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  TaskPriority,
} from "../../types";
import { calculateTaskCompletionXp } from "../../utils/xpEngine";

const PRIORITIES: TaskPriority[] = ["Low", "Medium", "High"];

interface TaskEditorProps {
  editingTask: StudyTaskRecord | null;
  defaultDate: string;
  todayIso: string;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  onClose: () => void;
  onSaved: (normalizedDate: string, isNew: boolean) => void;
}

export const TaskEditor: React.FC<TaskEditorProps> = ({
  editingTask,
  defaultDate,
  todayIso,
  subjects,
  chapters,
  onClose,
  onSaved,
}) => {
  const initialSubject = editingTask
    ? editingTask.subjectId
    : subjects[0]?.id ?? "physics";
  const initialChapterId = editingTask
    ? chapters.find(
        (c) =>
          c.id === editingTask.chapterId &&
          c.subjectId === editingTask.subjectId
      )?.id ??
      (editingTask.chapterId === "unavailable" ? "unavailable" : "")
    : chapters.find((c) => c.subjectId === initialSubject)?.id ?? "";

  const [title, setTitle] = useState(editingTask?.title ?? "");
  const [subjectId, setSubjectId] = useState<SubjectId>(initialSubject);
  const [chapterId, setChapterId] = useState(initialChapterId);
  const [plannedDate, setPlannedDate] = useState(
    editingTask
      ? editingTask.plannedDate
      : isValidIsoCalendarDate(defaultDate)
        ? defaultDate
        : todayIso
  );
  const [plannedMinutesInput, setPlannedMinutesInput] = useState(
    editingTask ? String(editingTask.plannedMinutes) : "25"
  );
  const [priority, setPriority] = useState<TaskPriority>(
    editingTask?.priority ?? "Medium"
  );
  const [notes, setNotes] = useState(editingTask?.notes ?? "");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === subjectId),
    [chapters, subjectId]
  );

  const handleSubjectSelect = (nextSubject: SubjectId) => {
    setSubjectId(nextSubject);
    const firstCh = chapters.find((c) => c.subjectId === nextSubject);
    setChapterId(firstCh?.id ?? "");
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError("Please enter a study task title.");
      return;
    }

    if (!isValidIsoCalendarDate(plannedDate)) {
      setFormError("Please enter a valid planned date.");
      return;
    }

    const parsedMinutes = Number(plannedMinutesInput.trim());
    if (
      !plannedMinutesInput.trim() ||
      !Number.isFinite(parsedMinutes) ||
      !Number.isInteger(parsedMinutes) ||
      parsedMinutes < 5 ||
      parsedMinutes > 240
    ) {
      setFormError(
        "Duration must be a whole number between 5 and 240 minutes."
      );
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setFormError(null);

    try {
      const normalizedDate = plannedDate.trim();
      const targetChapterId = chapterId === "unavailable" ? "" : chapterId;
      if (editingTask) {
        await updateStudyTask(editingTask.id, {
          title: trimmedTitle,
          subjectId,
          chapterId:
            chapterId === "unavailable" && subjectId === editingTask.subjectId
              ? undefined
              : targetChapterId,
          plannedDate: normalizedDate,
          plannedMinutes: parsedMinutes,
          priority,
          notes,
        });
      } else {
        await createStudyTask({
          title: trimmedTitle,
          subjectId,
          chapterId: targetChapterId,
          plannedDate: normalizedDate,
          plannedMinutes: parsedMinutes,
          priority,
          notes,
        });
      }

      onSaved(normalizedDate, !editingTask);
      onClose();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to save study task."
      );
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        noValidate
        onSubmit={handleSaveTask}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3
            id="task-modal-title"
            className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
          >
            {editingTask ? "Edit Study Task" : "Schedule Study Task"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Task Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Solve NCERT back exercises 1–12"
            autoFocus
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Subject
            </label>
            <select
              value={subjectId}
              onChange={(e) => handleSubjectSelect(e.target.value as SubjectId)}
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
              Chapter
            </label>
            <select
              value={chapterId}
              onChange={(e) => setChapterId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {chapterId === "unavailable" ? (
                <option value="unavailable">
                  Unavailable chapter · Historical reference
                </option>
              ) : null}
              {subjectChapters.length === 0 ? (
                <option value="">General Subject Study</option>
              ) : (
                subjectChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Planned Date
            </label>
            <input
              type="date"
              value={plannedDate}
              onChange={(e) => setPlannedDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Duration (mins)
            </label>
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              value={plannedMinutesInput}
              onChange={(e) => setPlannedMinutesInput(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Priority
            </label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p} (+{calculateTaskCompletionXp(p)} XP)
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Notes (optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Focus target or textbook page range"
            className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
          />
        </div>

        {formError ? (
          <p className="text-xs text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white active:scale-[0.98] transition-all"
          >
            {isSaving
              ? "Saving..."
              : editingTask
                ? "Save Changes"
                : "Add Task"}
          </button>
        </div>
      </form>
    </div>
  );
};
