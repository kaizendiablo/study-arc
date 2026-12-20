import React, { useState } from "react";
import { AlertCircle, X } from "lucide-react";
import { createManualQuestion } from "../../db/studyArcDb";
import {
  ALL_QUESTION_CATEGORIES,
  ALL_QUESTION_DIFFICULTIES,
} from "../../questions/questionRepository";
import type {
  ChapterRecord,
  QuestionCategory,
  QuestionDifficulty,
} from "../../types";

interface ManualQuestionModalProps {
  activeChapter: ChapterRecord | undefined;
  onClose: () => void;
  onSaved: (notice: string) => void;
}

export const ManualQuestionModal: React.FC<ManualQuestionModalProps> = ({
  activeChapter,
  onClose,
  onSaved,
}) => {
  const [mTopic, setMTopic] = useState("");
  const [mCategory, setMCategory] = useState<QuestionCategory>("MCQ");
  const [mDifficulty, setMDifficulty] = useState<QuestionDifficulty>("Medium");
  const [mMarks, setMMarks] = useState(1);
  const [mPrompt, setMPrompt] = useState("");
  const [mOpt0, setMOpt0] = useState("");
  const [mOpt1, setMOpt1] = useState("");
  const [mOpt2, setMOpt2] = useState("");
  const [mOpt3, setMOpt3] = useState("");
  const [mCorrectIdx, setMCorrectIdx] = useState(0);
  const [mAnswerText, setMAnswerText] = useState("");
  const [mExplanation, setMExplanation] = useState("");
  const [mSourceType, setMSourceType] = useState<
    "manual_local" | "verified_pyq"
  >("manual_local");
  const [mPyqYear, setMPyqYear] = useState("");
  const [mError, setMError] = useState<string | null>(null);

  const handleSaveManualQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChapter) {
      setMError("Please select a chapter first.");
      return;
    }
    if (!mPrompt.trim() || !mAnswerText.trim()) {
      setMError("Question prompt and correct/model answer are required.");
      return;
    }
    const isObj = mCategory === "MCQ" || mCategory === "Assertion and Reason";
    const opts = isObj
      ? [mOpt0, mOpt1, mOpt2, mOpt3].map((o) => o.trim()).filter(Boolean)
      : undefined;
    if (isObj && (!opts || opts.length < 2)) {
      setMError("Objective questions require at least 2 options.");
      return;
    }

    await createManualQuestion({
      subjectId: activeChapter.subjectId,
      chapterId: activeChapter.id,
      chapterTitle: activeChapter.title,
      topic: mTopic.trim() || activeChapter.title,
      category: mCategory,
      difficulty: mDifficulty,
      marks: mMarks,
      prompt: mPrompt,
      options: opts,
      correctOptionIndex: isObj
        ? Math.min(mCorrectIdx, (opts?.length ?? 1) - 1)
        : undefined,
      correctAnswerText: mAnswerText,
      markingScheme: [mExplanation.trim() || mAnswerText.trim()],
      explanation: mExplanation.trim() || mAnswerText.trim(),
      sourceType: mSourceType,
      pyqYearLabel: mSourceType === "verified_pyq" ? mPyqYear : undefined,
    });

    onSaved("Saved question to your local Question Bank.");
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <form
        onSubmit={handleSaveManualQuestion}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-enter w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
            Add Manual Question or Verified PYQ
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium mb-1">
              Source Provenance
            </label>
            <select
              value={mSourceType}
              onChange={(e) =>
                setMSourceType(
                  e.target.value as "manual_local" | "verified_pyq"
                )
              }
              className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="manual_local">Manual Local Practice</option>
              <option value="verified_pyq">User-Verified CBSE PYQ</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Category</label>
            <select
              value={mCategory}
              onChange={(e) =>
                setMCategory(e.target.value as QuestionCategory)
              }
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
              value={mDifficulty}
              onChange={(e) =>
                setMDifficulty(e.target.value as QuestionDifficulty)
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Topic</label>
            <input
              type="text"
              value={mTopic}
              onChange={(e) => setMTopic(e.target.value)}
              placeholder="Sub-topic name"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
          <div>
            <label
              htmlFor="manual-question-marks"
              className="block text-xs font-medium mb-1"
            >
              Marks
            </label>
            <input
              id="manual-question-marks"
              type="number"
              min={1}
              max={10}
              value={mMarks}
              onChange={(e) =>
                setMMarks(Math.max(1, Math.min(10, Number(e.target.value) || 1)))
              }
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        </div>

        {mSourceType === "verified_pyq" ? (
          <div>
            <label
              htmlFor="manual-question-pyq-year"
              className="block text-xs font-medium mb-1"
            >
              CBSE Paper Year / Set
            </label>
            <input
              id="manual-question-pyq-year"
              type="text"
              value={mPyqYear}
              onChange={(e) => setMPyqYear(e.target.value)}
              placeholder="e.g., CBSE 2024 Set-1"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>
        ) : null}

        <div>
          <label className="block text-xs font-medium mb-1">
            Question Prompt
          </label>
          <textarea
            rows={3}
            value={mPrompt}
            onChange={(e) => setMPrompt(e.target.value)}
            placeholder="Enter exact question statement..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        {mCategory === "MCQ" || mCategory === "Assertion and Reason" ? (
          <div className="space-y-2">
            <label className="block text-xs font-medium">
              Options (Select correct option radio)
            </label>
            {[
              { val: mOpt0, set: setMOpt0, idx: 0 },
              { val: mOpt1, set: setMOpt1, idx: 1 },
              { val: mOpt2, set: setMOpt2, idx: 2 },
              { val: mOpt3, set: setMOpt3, idx: 3 },
            ].map((opt) => (
              <div key={opt.idx} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="manual-opt"
                  checked={mCorrectIdx === opt.idx}
                  onChange={() => setMCorrectIdx(opt.idx)}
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
            Model / Correct Answer
          </label>
          <textarea
            rows={2}
            value={mAnswerText}
            onChange={(e) => setMAnswerText(e.target.value)}
            placeholder="Correct option text or step-by-step marking scheme answer..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">
            Explanation (optional)
          </label>
          <input
            type="text"
            value={mExplanation}
            onChange={(e) => setMExplanation(e.target.value)}
            placeholder="Brief reasoning or textbook formula"
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        {mError ? (
          <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{mError}</span>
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
            className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
          >
            Save to Bank
          </button>
        </div>
      </form>
    </div>
  );
};
