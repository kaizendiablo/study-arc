import React from "react";
import {
  saveQuestionsToBank,
  toggleQuestionBookmark,
} from "../../db/studyArcDb";
import type { DraftAnswerMap } from "../../questions/assessmentEngine";
import { isObjectiveQuestion } from "../../questions/questionEvaluator";
import type { QuestionRecord } from "../../types";
import { QuestionDisplay } from "./QuestionDisplay";

interface AnswerSubmissionPanelProps {
  activeQuestions: QuestionRecord[];
  storedQuestions: QuestionRecord[];
  answers: DraftAnswerMap;
  isSubmitting: boolean;
  onChangeAnswers: React.Dispatch<React.SetStateAction<DraftAnswerMap>>;
  onQuestionInteract?: (questionId: string) => void;
  onSubmit: () => void;
}

export const AnswerSubmissionPanel: React.FC<AnswerSubmissionPanelProps> = ({
  activeQuestions,
  storedQuestions,
  answers,
  isSubmitting,
  onChangeAnswers,
  onQuestionInteract,
  onSubmit,
}) => {
  return (
    <div className="space-y-4">
      {activeQuestions.map((q, idx) => {
        const draft = answers[q.id] ?? {};
        const objective = isObjectiveQuestion(q);
        const storedItem = storedQuestions.find((item) => item.id === q.id);
        const isBookmarked = storedItem?.bookmarked ?? q.bookmarked;
        return (
          <div
            key={q.id}
            onPointerDown={() => onQuestionInteract?.(q.id)}
            onFocus={() => onQuestionInteract?.(q.id)}
            className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800 space-y-3"
          >
            <QuestionDisplay
              question={q}
              index={idx}
              isBookmarked={Boolean(isBookmarked)}
              onToggleBookmark={async () => {
                if (!storedItem) {
                  await saveQuestionsToBank([{ ...q, bookmarked: true }]);
                } else {
                  await toggleQuestionBookmark(q.id);
                }
              }}
            />

            {objective && q.options ? (
              <div className="space-y-2">
                {q.options.map((opt, optIdx) => (
                  <label
                    key={optIdx}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      draft.selectedOptionIndex === optIdx
                        ? "bg-sky-500/12 border-sky-500/50 text-slate-900 dark:text-slate-50"
                        : "border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`qf-${q.id}`}
                      checked={draft.selectedOptionIndex === optIdx}
                      onChange={() => {
                        onQuestionInteract?.(q.id);
                        onChangeAnswers((prev) => ({
                          ...prev,
                          [q.id]: {
                            ...prev[q.id],
                            selectedOptionIndex: optIdx,
                          },
                        }));
                      }}
                      className="mt-0.5 accent-sky-600"
                    />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            ) : (
              <textarea
                rows={4}
                value={draft.studentAnswer ?? ""}
                onChange={(e) => {
                  onQuestionInteract?.(q.id);
                  onChangeAnswers((prev) => ({
                    ...prev,
                    [q.id]: {
                      ...prev[q.id],
                      studentAnswer: e.target.value,
                    },
                  }));
                }}
                placeholder="Write steps, formulas, or code cleanly..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            )}
          </div>
        );
      })}

      <div className="flex items-center justify-end gap-2 pt-2">
        <button
          type="button"
          disabled={isSubmitting}
          onClick={onSubmit}
          className="px-5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white"
        >
          {isSubmitting
            ? "Evaluating & Updating Mastery..."
            : "Submit & Evaluate"}
        </button>
      </div>
    </div>
  );
};
