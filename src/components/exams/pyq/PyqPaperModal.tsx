import React, { useState } from "react";
import { AlertCircle, ShieldAlert, X } from "lucide-react";
import { createPyqPaper, updatePyqPaper } from "../../../db/studyArcDb";
import type { PyqPaperRecord, SubjectId, SubjectRecord } from "../../../types";

interface PyqPaperModalProps {
  subjects: SubjectRecord[];
  editingPaper: PyqPaperRecord | null;
  onClose: () => void;
  onSaved: (notice: string) => void;
}

export const PyqPaperModal: React.FC<PyqPaperModalProps> = ({
  subjects,
  editingPaper,
  onClose,
  onSaved,
}) => {
  const [subjectId, setSubjectId] = useState<SubjectId>(
    editingPaper?.subjectId ?? subjects[0]?.id ?? "physics"
  );
  const [year, setYear] = useState<string>(
    editingPaper ? String(editingPaper.year) : ""
  );
  const [academicYear, setAcademicYear] = useState(
    editingPaper?.academicYear ?? ""
  );
  const [paperSet, setPaperSet] = useState(editingPaper?.paperSet ?? "");
  const [paperCode, setPaperCode] = useState(editingPaper?.paperCode ?? "");
  const [title, setTitle] = useState(editingPaper?.title ?? "");
  const [totalMarks, setTotalMarks] = useState(
    editingPaper?.totalMarks ? String(editingPaper.totalMarks) : ""
  );
  const [durationMinutes, setDurationMinutes] = useState(
    editingPaper?.durationMinutes ? String(editingPaper.durationMinutes) : ""
  );
  const [sourceUrl, setSourceUrl] = useState(editingPaper?.sourceUrl ?? "");
  const [markingSchemeUrl, setMarkingSchemeUrl] = useState(
    editingPaper?.officialMarkingSchemeUrl ?? ""
  );
  const [notes, setNotes] = useState(editingPaper?.sourceNote ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsedYear = Number(year.trim());
    if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2099) {
      setError("Enter a valid 4-digit examination year (2000–2099).");
      return;
    }

    const payload = {
      subjectId,
      year: parsedYear,
      academicYear: academicYear.trim(),
      paperSet: paperSet.trim(),
      paperCode: paperCode.trim() || undefined,
      title: title.trim(),
      totalMarks: totalMarks.trim() ? Number(totalMarks.trim()) : undefined,
      durationMinutes: durationMinutes.trim()
        ? Number(durationMinutes.trim())
        : undefined,
      sourceUrl: sourceUrl.trim() || undefined,
      officialMarkingSchemeUrl: markingSchemeUrl.trim() || undefined,
      sourceNote: notes.trim() || undefined,
    };

    setSaving(true);
    try {
      if (editingPaper) {
        await updatePyqPaper(editingPaper.id, payload);
        onSaved("Updated PYQ paper record. Verification status remains unverified.");
      } else {
        await createPyqPaper(payload);
        onSaved("Created PYQ paper record (marked as User-Entered / Unverified).");
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save paper record.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
            {editingPaper ? "Edit PYQ Paper Record" : "Add PYQ Paper Record"}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-start gap-2 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            User-created paper records are always saved as{" "}
            <strong>User-Entered (Unverified)</strong>. Adding a source URL does
            not automatically verify official authenticity. Leave unavailable
            codes, links, or marking schemes blank.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Subject *</label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value as SubjectId)}
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Paper Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., CBSE Physics Main Paper"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              Exam Year *
            </label>
            <input
              type="number"
              min={2000}
              max={2099}
              value={year}
              onChange={(e) => setYear(e.target.value)}
              placeholder="2024"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Academic Yr *
            </label>
            <input
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="2023-24"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Set *</label>
            <input
              type="text"
              value={paperSet}
              onChange={(e) => setPaperSet(e.target.value)}
              placeholder="Set-1"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Paper Code</label>
            <input
              type="text"
              value={paperCode}
              onChange={(e) => setPaperCode(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              Total Marks (optional)
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={totalMarks}
              onChange={(e) => setTotalMarks(e.target.value)}
              placeholder="Leave blank if unknown"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Duration in min (optional)
            </label>
            <input
              type="number"
              min={1}
              max={360}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              placeholder="Leave blank if unknown"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Source URL (optional)
          </label>
          <input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Official Marking Scheme URL (optional)
          </label>
          <input
            type="url"
            value={markingSchemeUrl}
            onChange={(e) => setMarkingSchemeUrl(e.target.value)}
            placeholder="https://..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Notes / Reference (optional)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Where you obtained this paper or any remarks..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        {error ? (
          <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
          >
            {saving
              ? "Saving..."
              : editingPaper
                ? "Save Changes"
                : "Create Paper"}
          </button>
        </div>
      </form>
    </div>
  );
};
