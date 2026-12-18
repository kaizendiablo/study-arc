import React, { useState } from "react";
import {
  CalendarPlus,
  Check,
  CheckCircle2,
  Cpu,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import {
  approveScheduleRecommendationBlocks,
  createExamEvent,
  deleteExamEvent,
  dismissScheduleRecommendation,
  saveScheduleRecommendation,
} from "../db/studyArcDb";
import { generateAdaptiveSchedule } from "../planner/adaptivePlanner";
import type {
  ExamEventRecord,
  MistakeRecord,
  ProposedScheduleBlock,
  RevisionItemRecord,
  ScheduleRecommendationRecord,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
} from "../types";
import { getSubjectVisualTheme } from "../utils/subjectTheme";

interface AdaptivePlannerViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  tasks: StudyTaskRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  recommendations: ScheduleRecommendationRecord[];
  targetDate: string;
}

export const AdaptivePlannerView: React.FC<AdaptivePlannerViewProps> = ({
  snapshot,
  subjects,
  tasks,
  revisions,
  mistakes,
  exams,
  recommendations,
  targetDate,
}) => {
  const [scope, setScope] = useState<"daily" | "weekly">("daily");
  const [availableMinutes, setAvailableMinutes] = useState<number>(
    snapshot.profile.dailyAvailableMinutes || 120
  );
  const [instructions, setInstructions] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Exam creator state
  const [showExamForm, setShowExamForm] = useState(false);
  const [examTitle, setExamTitle] = useState("");
  const [examSubject, setExamSubject] = useState<SubjectId | "all">("physics");
  const [examDate, setExamDate] = useState(snapshot.todayIso);

  const pendingRec = recommendations.find((r) => r.status === "pending_approval");
  const [selectedTempIds, setSelectedTempIds] = useState<Set<string>>(
    () => new Set()
  );
  const [editedMinutes, setEditedMinutes] = useState<Record<string, number>>({});

  const activeProposal = pendingRec;

  const isBlockSelected = (blk: ProposedScheduleBlock) => {
    if (selectedTempIds.size > 0) return selectedTempIds.has(blk.tempId);
    return blk.accepted !== false;
  };

  const handleGenerate = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setStatusBanner(null);

    try {
      const { recommendation, aiError } = await generateAdaptiveSchedule({
        snapshot,
        tasks,
        revisions,
        mistakes,
        exams,
        scope,
        targetDate,
        dailyAvailableMinutes: availableMinutes,
        instructions,
      });

      await saveScheduleRecommendation(recommendation);
      setSelectedTempIds(new Set(recommendation.blocks.map((b) => b.tempId)));
      setEditedMinutes({});

      if (recommendation.blocks.length === 0) {
        setStatusBanner(
          "Your confirmed schedule already uses today's available study budget. Increase daily available time or switch to Weekly Plan."
        );
      } else if (recommendation.engineMode === "ai_assisted") {
        setStatusBanner(
          `AI Adaptive Planner proposed ${recommendation.blocks.length} blocks (${scope}). Review and approve below before adding to your schedule.`
        );
      } else {
        setStatusBanner(
          `Rule-Based Adaptive Planner proposed ${recommendation.blocks.length} blocks offline${aiError ? ` (${aiError})` : ""}. Review and approve below.`
        );
      }
    } finally {
      setIsGenerating(false);
    }
  };

  const handleToggleBlock = (blk: ProposedScheduleBlock) => {
    if (!activeProposal) return;
    const baseSet =
      selectedTempIds.size > 0
        ? new Set(selectedTempIds)
        : new Set(
            activeProposal.blocks
              .filter((b) => b.accepted !== false)
              .map((b) => b.tempId)
          );
    if (baseSet.has(blk.tempId)) baseSet.delete(blk.tempId);
    else baseSet.add(blk.tempId);
    setSelectedTempIds(baseSet);
  };

  const handleApproveSelected = async () => {
    if (!activeProposal) return;
    const accepted = activeProposal.blocks
      .filter((b) => isBlockSelected(b))
      .map((b) => ({
        ...b,
        plannedMinutes: editedMinutes[b.tempId] ?? b.plannedMinutes,
      }));

    if (accepted.length === 0) {
      setStatusBanner("Select at least one proposed block to add.");
      return;
    }

    const created = await approveScheduleRecommendationBlocks({
      recommendationId: activeProposal.id,
      acceptedBlocks: accepted,
      source:
        activeProposal.engineMode === "ai_assisted"
          ? "ai_planner"
          : "rule_planner",
    });
    setSelectedTempIds(new Set());
    setStatusBanner(
      `Added ${created.length} approved study block(s) to your Planner without modifying your existing tasks.`
    );
  };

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
    <div className="space-y-6">
      {/* Adaptive Plan Generator */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-500" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                AI & Rule-Based Adaptive Academic Planner
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Builds non-destructive daily/weekly proposals grounded in mastery gaps, overdue catch-up, revisions, exams, and your daily time cap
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
              onChange={(e) => setScope(e.target.value as "daily" | "weekly")}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="daily">Daily Plan</option>
              <option value="weekly">Weekly Plan</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Daily Budget (m)
            </label>
            <input
              type="number"
              min={25}
              max={480}
              step={15}
              value={availableMinutes}
              onChange={(e) =>
                setAvailableMinutes(
                  Math.max(25, Math.min(480, Number(e.target.value) || 120))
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
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g., Prioritize Physics numericals and pending revisions"
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            />
          </div>

          <div className="sm:col-span-3 flex justify-end">
            <button
              type="button"
              disabled={isGenerating}
              onClick={handleGenerate}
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
                <label className="block text-[11px] font-medium mb-1">Subject</label>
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

        {statusBanner ? (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
            {statusBanner}
          </div>
        ) : null}

        {/* Pending Approval Review Drawer */}
        {activeProposal && activeProposal.blocks.length > 0 ? (
          <div className="p-4 rounded-xl border border-violet-400/50 bg-violet-500/5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-violet-700 dark:text-violet-300">
                  Pending Student Approval ·{" "}
                  {activeProposal.engineMode === "ai_assisted"
                    ? "AI-Assisted Proposal"
                    : "Offline Rule-Based Proposal"}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {activeProposal.summaryReason}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => dismissScheduleRecommendation(activeProposal.id)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Dismiss</span>
                </button>
                <button
                  type="button"
                  onClick={handleApproveSelected}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve & Add to Planner</span>
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {activeProposal.blocks.map((blk) => {
                const selected = isBlockSelected(blk);
                const subj = getSubjectById(blk.subjectId, subjects);
                const theme = getSubjectVisualTheme(blk.subjectId);
                const mins = editedMinutes[blk.tempId] ?? blk.plannedMinutes;
                return (
                  <div
                    key={blk.tempId}
                    className={`p-3.5 rounded-xl border transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      selected
                        ? "bg-white dark:bg-[#0D1426] border-sky-500/45"
                        : "bg-slate-50/70 dark:bg-[#080D1B]/60 border-slate-200/70 dark:border-slate-800 opacity-65"
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleToggleBlock(blk)}
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          selected
                            ? "bg-sky-600 border-sky-600 text-white"
                            : "border-slate-300 dark:border-slate-600"
                        }`}
                      >
                        {selected ? <Check className="w-3 h-3 stroke-[2.5]" /> : null}
                      </button>

                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-semibold ${theme.textClass}`}>
                            {subj.shortName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-violet-600 dark:text-violet-400 font-medium">
                            {blk.taskType}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-slate-500">
                            {blk.plannedDate}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-500">{blk.priority}</span>
                        </div>
                        <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {blk.title}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {blk.reason} <span className="font-medium">Goal:</span>{" "}
                          {blk.completionCriteria}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <input
                        type="number"
                        min={10}
                        max={180}
                        step={5}
                        aria-label={`Duration for ${blk.title}`}
                        value={mins}
                        onChange={(e) =>
                          setEditedMinutes((prev) => ({
                            ...prev,
                            [blk.tempId]: Math.max(
                              10,
                              Math.min(180, Number(e.target.value) || blk.plannedMinutes)
                            ),
                          }))
                        }
                        className="w-16 px-2 py-1 text-xs font-mono text-right bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-700 rounded"
                      />
                      <span className="text-xs font-mono text-slate-500">m</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
};
