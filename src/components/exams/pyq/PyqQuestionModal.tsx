import React, { useMemo, useState } from "react";
import { AlertCircle, ShieldAlert, X } from "lucide-react";
import { createPyqQuestion, updatePyqQuestion } from "../../../db/studyArcDb";
import {
  ALL_QUESTION_CATEGORIES,
  ALL_QUESTION_DIFFICULTIES,
} from "../../../questions/questionRepository";
import type {
  ChapterRecord,
  PyqPaperRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectId,
  SubjectRecord,
} from "../../../types";

interface PyqQuestionModalProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  papers: PyqPaperRecord[];
  initialPaperId?: string;
  editingQuestion: QuestionRecord | null;
  onClose: () => void;
  onSaved: (notice: string) => void;
}

export const PyqQuestionModal: React.FC<PyqQuestionModalProps> = ({
  subjects,
  chapters,
  papers,
  initialPaperId,
  editingQuestion,
  onClose,
  onSaved,
}) => {
  const defaultPaperId = editingQuestion?.pyqPaperId ?? initialPaperId ?? "";
  const defaultPaper = papers.find((p) => p.id === defaultPaperId);

  const [pyqPaperId, setPyqPaperId] = useState(defaultPaperId);
  const [subjectId, setSubjectId] = useState<SubjectId>(
    editingQuestion?.subjectId ?? defaultPaper?.subjectId ?? subjects[0]?.id ?? "physics"
  );
  const [chapterId, setChapterId] = useState(editingQuestion?.chapterId ?? "");
  const [topic, setTopic] = useState(editingQuestion?.topic ?? "");
  const [conceptTagsText, setConceptTagsText] = useState(
    editingQuestion?.conceptTags.join(", ") ?? ""
  );
  const [category, setCategory] = useState<QuestionCategory>(
    editingQuestion?.category ?? "Short Answer"
  );
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(
    editingQuestion?.difficulty ?? "Board Level"
  );
  const [marks, setMarks] = useState<number>(editingQuestion?.marks ?? 2);
  const [yearText, setYearText] = useState(
    editingQuestion?.pyqYear
      ? String(editingQuestion.pyqYear)
      : defaultPaper
        ? String(defaultPaper.year)
        : ""
  );
  const [paperSetText, setPaperSetText] = useState(
    editingQuestion?.pyqSetLabel ?? defaultPaper?.paperSet ?? ""
  );
  const [sectionTag, setSectionTag] = useState(editingQuestion?.sectionTag ?? "");
  const [prompt, setPrompt] = useState(editingQuestion?.prompt ?? "");
  const [opt0, setOpt0] = useState(editingQuestion?.options?.[0] ?? "");
  const [opt1, setOpt1] = useState(editingQuestion?.options?.[1] ?? "");
  const [opt2, setOpt2] = useState(editingQuestion?.options?.[2] ?? "");
  const [opt3, setOpt3] = useState(editingQuestion?.options?.[3] ?? "");
  const [correctOptionIndex, setCorrectOptionIndex] = useState(
    editingQuestion?.correctOptionIndex ?? 0
  );
  const [correctAnswerText, setCorrectAnswerText] = useState(
    editingQuestion?.correctAnswerText ?? ""
  );
  const [markingSchemeText, setMarkingSchemeText] = useState(
    editingQuestion?.markingScheme.join("\n") ?? ""
  );
  const [explanation, setExplanation] = useState(
    editingQuestion?.explanation ?? ""
  );
  const [sourceUrl, setSourceUrl] = useState(editingQuestion?.sourceUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedPaper = papers.find((p) => p.id === pyqPaperId);
  const effectiveSubjectId = selectedPaper?.subjectId ?? subjectId;
  const scopedChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === effectiveSubjectId),
    [chapters, effectiveSubjectId]
  );
  const activeChapter =
    scopedChapters.find((c) => c.id === chapterId) ?? scopedChapters[0];

  const isObjective = category === "MCQ" || category === "Assertion and Reason";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!activeChapter) {
      setError("Please select a valid chapter for this subject.");
      return;
    }
    if (!prompt.trim() || !correctAnswerText.trim()) {
      setError("Question prompt and answer reference are required.");
      return;
    }

    const opts = isObjective
      ? [opt0, opt1, opt2, opt3].map((o) => o.trim()).filter(Boolean)
      : undefined;
    if (isObjective && (!opts || opts.length < 2)) {
      setError("Objective questions require at least 2 options.");
      return;
    }

    const parsedYear = yearText.trim() ? Number(yearText.trim()) : undefined;
    if (
      parsedYear !== undefined &&
      (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2099)
    ) {
      setError("Examination year must be between 2000 and 2099, or left blank.");
      return;
    }

    const conceptTags = conceptTagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const markingScheme = markingSchemeText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    const payload = {
      pyqPaperId: pyqPaperId || undefined,
      subjectId: effectiveSubjectId,
      chapterId: activeChapter.id,
      chapterTitle: activeChapter.title,
      topic: topic.trim() || activeChapter.title,
      conceptTags,
      category,
      difficulty,
      marks,
      pyqYear: selectedPaper ? selectedPaper.year : parsedYear,
      pyqSetLabel: selectedPaper
        ? selectedPaper.paperSet
        : paperSetText.trim() || undefined,
      sectionTag: sectionTag.trim() || undefined,
      prompt: prompt.trim(),
      options: opts,
      correctOptionIndex: isObjective
        ? Math.min(correctOptionIndex, (opts?.length ?? 1) - 1)
        : undefined,
      correctAnswerText: correctAnswerText.trim(),
      markingScheme,
      explanation: explanation.trim(),
      sourceUrl: sourceUrl.trim() || undefined,
    };

    setSaving(true);
    try {
      if (editingQuestion) {
        await updatePyqQuestion(editingQuestion.id, payload);
        onSaved("Updated PYQ question (remains User-Entered / Unverified).");
      } else {
        await createPyqQuestion(payload);
        onSaved("Added PYQ question (saved as User-Entered / Unverified).");
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save question.");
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
        className="animate-modal-enter w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
            {editingQuestion ? "Edit PYQ Question" : "Add PYQ Question"}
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
            User-entered PYQs remain <strong>Unverified</strong> until matched
            through a trusted official verification check. Leave marking scheme
            or explanation blank if you do not have reliable references.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              Linked Paper (optional)
            </label>
            <select
              value={pyqPaperId}
              onChange={(e) => {
                const nextId = e.target.value;
                setPyqPaperId(nextId);
                const found = papers.find((p) => p.id === nextId);
                if (found) {
                  setSubjectId(found.subjectId);
                  setYearText(String(found.year));
                  setPaperSetText(found.paperSet);
                  setChapterId("");
                }
              }}
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="">Standalone PYQ (not linked to paper)</option>
              {papers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.year} {p.paperSet} — {p.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Subject</label>
            <select
              value={effectiveSubjectId}
              disabled={Boolean(selectedPaper)}
              onChange={(e) => {
                setSubjectId(e.target.value as SubjectId);
                setChapterId("");
              }}
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Chapter *</label>
            <select
              value={activeChapter?.id ?? ""}
              onChange={(e) => setChapterId(e.target.value)}
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {scopedChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Marks *</label>
            <input
              type="number"
              min={1}
              max={10}
              value={marks}
              onChange={(e) =>
                setMarks(Math.max(1, Math.min(10, Number(e.target.value) || 1)))
              }
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as QuestionCategory)}
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {ALL_QUESTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Difficulty</label>
            <select
              value={difficulty}
              onChange={(e) =>
                setDifficulty(e.target.value as QuestionDifficulty)
              }
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              {ALL_QUESTION_DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Exam Year</label>
            <input
              type="number"
              min={2000}
              max={2099}
              disabled={Boolean(selectedPaper)}
              value={yearText}
              onChange={(e) => setYearText(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Paper Set</label>
            <input
              type="text"
              disabled={Boolean(selectedPaper)}
              value={paperSetText}
              onChange={(e) => setPaperSetText(e.target.value)}
              placeholder="Optional"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg disabled:opacity-60"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">Topic</label>
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="Sub-topic"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Concept Tags (comma separated)
            </label>
            <input
              type="text"
              value={conceptTagsText}
              onChange={(e) => setConceptTagsText(e.target.value)}
              placeholder="e.g., Gauss Law, Flux"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Section Tag (optional)
            </label>
            <input
              type="text"
              value={sectionTag}
              onChange={(e) => setSectionTag(e.target.value)}
              placeholder="e.g., Section C"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Question Statement *
          </label>
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter exact question text..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        {isObjective ? (
          <div className="space-y-2">
            <label className="block text-xs font-medium">
              Options (Select the correct option)
            </label>
            {[
              { val: opt0, set: setOpt0, idx: 0 },
              { val: opt1, set: setOpt1, idx: 1 },
              { val: opt2, set: setOpt2, idx: 2 },
              { val: opt3, set: setOpt3, idx: 3 },
            ].map((opt) => (
              <div key={opt.idx} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="pyq-opt"
                  checked={correctOptionIndex === opt.idx}
                  onChange={() => setCorrectOptionIndex(opt.idx)}
                  className="accent-sky-600"
                />
                <input
                  type="text"
                  value={opt.val}
                  onChange={(e) => opt.set(e.target.value)}
                  placeholder={`Option ${opt.idx + 1}`}
                  className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            ))}
          </div>
        ) : null}

        <div>
          <label className="block text-xs font-medium mb-1">
            Answer Reference *
          </label>
          <textarea
            rows={2}
            value={correctAnswerText}
            onChange={(e) => setCorrectAnswerText(e.target.value)}
            placeholder="Verified answer or reference answer..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              Marking Scheme Points (optional, one per line)
            </label>
            <textarea
              rows={2}
              value={markingSchemeText}
              onChange={(e) => setMarkingSchemeText(e.target.value)}
              placeholder="Leave blank if unavailable"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Explanation (optional)
            </label>
            <textarea
              rows={2}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              placeholder="Leave blank if unavailable"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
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
              : editingQuestion
                ? "Save Changes"
                : "Add PYQ Question"}
          </button>
        </div>
      </form>
    </div>
  );
};
