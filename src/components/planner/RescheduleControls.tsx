import React, { useState } from "react";
import { CalendarPlus, Cpu, Plus, Sparkles, Trash2 } from "lucide-react";
import { createExamEvent, deleteExamEvent } from "../../db/studyArcDb";
import type { ExamEventRecord, SubjectId, SubjectRecord } from "../../types";

interface RescheduleControlsProps {
  scope: "daily" | "weekly";
  availableMinutes: number;
  maxAvailableMinutes: number;
  instructions: string;
  isGenerating: boolean;
  exams: ExamEventRecord[];
  subjects: SubjectRecord[];
  defaultExamDate: string;
  onScopeChange: (scope: "daily" | "weekly") => void;
  onAvailableMinutesChange: (minutes: number) => void;
  onInstructionsChange: (value: string) => void;
  onGenerate: () => void;
}

export const RescheduleControls: React.FC<RescheduleControlsProps> = ({
  scope,
  availableMinutes,
  maxAvailableMinutes,
  instructions,
  isGenerating,
  exams,
  subjects,
  defaultExamDate,
  onScopeChange,
  onAvailableMinutesChange,
  onInstructionsChange,
  onGenerate,
}) => {
  const [showExamForm, setShowExamForm] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [examSubject, setExamSubject] = useState<SubjectId | "all">("physics");
  const [examDate, setExamDate] = useState(defaultExamDate);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim()) return;
    await createExamEvent({
      title: examTitle.trim(),
      subjectId: examSubject,
      examDate,
    });
    setExamTitle("");
    setShowExamForm(false);
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-500" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
              AI & Rule-Based Adaptive Academic Planner
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Builds non-destructive daily/weekly proposals grounded in mastery
            gaps, overdue catch-up, revisions, exams, and your daily time cap
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowExamForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap self-start sm:self-auto"
        >
          <CalendarPlus className="w-3.5 h-3.5" />
          <span>Upcoming Exams ({exams.length})</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Scope
          </label>
          <select
            value={scope}
            onChange={(e) =>
              onScopeChange(e.target.value as "daily" | "weekly")
            }
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="daily">Daily Plan</option>
            <option value="weekly">Weekly Plan</option>
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Usable Cap (m)
          </label>
          <input
            type="number"
            min={0}
            max={480}
            step={15}
            value={availableMinutes}
            onChange={(e) =>
              onAvailableMinutesChange(
                Math.max(
                  0,
                  Math.min(
                    maxAvailableMinutes || 480,
                    Number(e.target.value) || 0
                  )
                )
              )
            }
            className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="sm:col-span-5">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Preferences / Focus Note (optional)
          </label>
          <input
            type="text"
            value={instructions}
            onChange={(e) => onInstructionsChange(e.target.value)}
            placeholder="e.g., Prioritize Physics numericals and pending revisions"
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>

        <div className="sm:col-span-3 flex justify-end">
          <button
            type="button"
            disabled={isGenerating}
            onClick={onGenerate}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white whitespace-nowrap"
          >
            <Cpu className="w-3.5 h-3.5" />
            <span>
              {isGenerating ? "Generating..." : "Propose Adaptive Plan"}
            </span>
          </button>
        </div>
      </div>

      {/* Exam Events Drawer */}
      {showExamForm ? (
        <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-3">
          <form
            onSubmit={handleCreateExam}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-5">
              <label className="block text-[11px] font-medium mb-1">
                Upcoming School Test / Pre-Board / Exam
              </label>
              <input
                type="text"
                value={examTitle}
                onChange={(e) => setExamTitle(e.target.value)}
                placeholder="e.g., Unit Test 2 — Electrostatics & Current"
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-medium mb-1">
                Subject
              </label>
              <select
                value={examSubject}
                onChange={(e) =>
                  setExamSubject(e.target.value as SubjectId | "all")
                }
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                <option value="all">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.shortName}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium mb-1">Date</label>
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Exam</span>
              </button>
            </div>
          </form>

          {exams.length > 0 ? (
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
              {exams.map((ex) => (
                <div
                  key={ex.id}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {ex.title}
                    </span>{" "}
                    ·{" "}
                    <span className="font-mono text-slate-500">
                      {ex.examDate}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteExamEvent(ex.id)}
                    className="p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
};
