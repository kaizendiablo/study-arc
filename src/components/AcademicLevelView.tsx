import React, { useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CircleDashed,
  GitBranch,
  History,
  Lock,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import {
  addChapterDependency,
  deleteChapterDependency,
  syncSuggestedDependencies,
  updateProgressionPolicy,
} from "../db/studyArcDb";
import type {
  AcademicLevelNumber,
  AcademicLevelRequirementRule,
  ChapterDependencyRecord,
  ChapterRecord,
  DependencyStrength,
  SubjectRecord,
} from "../types";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { useProgressionHistory } from "../hooks/useScopedQueries";

interface AcademicLevelViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  dependencies: ChapterDependencyRecord[];
  onStartLevelAssessment: (targetLevel: AcademicLevelNumber) => void;
  onGoToQuestionForge: () => void;
}

export const AcademicLevelView: React.FC<AcademicLevelViewProps> = ({
  snapshot,
  subjects,
  chapters,
  dependencies,
  onStartLevelAssessment,
  onGoToQuestionForge,
}) => {
  const progressionHistory = useProgressionHistory();
  const { progression, policy } = snapshot;

  // Policy Editor state
  const [editingPolicy, setEditingPolicy] = useState(false);
  const [draftLevels, setDraftLevels] = useState<AcademicLevelRequirementRule[]>(
    () => policy.levels.map((l) => ({ ...l }))
  );

  // Dependency Creator state
  const [targetChapterId, setTargetChapterId] = useState<string>(
    chapters[1]?.id ?? chapters[0]?.id ?? ""
  );
  const [prereqChapterId, setPrereqChapterId] = useState<string>(
    chapters[0]?.id ?? ""
  );
  const [requiredConcept, setRequiredConcept] = useState("");
  const [depReason, setDepReason] = useState("");
  const [depStrength, setDepStrength] = useState<DependencyStrength>("required");
  const [depVerified, setDepVerified] = useState(true);
  const [depFeedback, setDepFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleOpenPolicyEditor = () => {
    setDraftLevels(policy.levels.map((l) => ({ ...l })));
    setEditingPolicy(true);
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProgressionPolicy(draftLevels);
    setEditingPolicy(false);
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    setDepFeedback(null);
    try {
      const created = await addChapterDependency({
        chapterId: targetChapterId,
        prerequisiteChapterId: prereqChapterId,
        requiredConcept: requiredConcept.trim() || "Foundational concepts",
        strength: depStrength,
        reason: depReason,
        verified: depVerified,
      });
      setDepFeedback({
        type: "success",
        text: created.verified
          ? "Added verified prerequisite rule."
          : "Added draft (unverified) rule. Unverified rules never lock chapters automatically.",
      });
      setRequiredConcept("");
      setDepReason("");
    } catch (err) {
      setDepFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not save prerequisite dependency.",
      });
    }
  };

  const handleSyncVerifiedTemplates = async () => {
    const added = await syncSuggestedDependencies();
    setDepFeedback({
      type: "success",
      text:
        added.length > 0
          ? `Added ${added.length} verified CBSE NCERT prerequisite rule(s) matching your non-placeholder chapters.`
          : "No new unambiguous CBSE NCERT prerequisite matches found (placeholder chapters are never auto-locked).",
    });
  };

  const chaptersById = new Map(chapters.map((c) => [c.id, c]));

  return (
    <div className="space-y-6">
      {/* Hybrid Academic Progression Hero */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Award className="w-4 h-4 shrink-0" />
              <span>
                Hybrid Academic Level System (Policy v{progression.policyVersion})
              </span>
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
              Level {progression.currentLevel} · {progression.currentRule.title}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Separate from RPG XP & Rank. Advancing requires genuine syllabus completion, evidence-backed chapter mastery from Question Forge, multi-subject coverage, and Level Assessments.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenPolicyEditor}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Configure Policy</span>
            </button>

            {progression.nextRule?.requiresLevelAssessment ? (
              <button
                type="button"
                onClick={() => onStartLevelAssessment(progression.nextRule!.level)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  Take Level {progression.nextRule.level} Assessment
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoToQuestionForge}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <span>Build Evidence in Question Forge</span>
              </button>
            )}
          </div>
        </div>

        {/* 5-Level Progression Roadmap */}
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          {policy.levels.map((lvl) => {
            const achieved = lvl.level <= progression.currentLevel;
            const isCurrent = lvl.level === progression.currentLevel;
            return (
              <div
                key={lvl.level}
                className={`p-3.5 rounded-xl border space-y-1.5 ${
                  isCurrent
                    ? "bg-sky-500/12 border-sky-500/50"
                    : achieved
                      ? "bg-amber-500/8 border-amber-500/35"
                      : "bg-slate-50/80 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800 opacity-85"
                }`}
              >
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="font-semibold">LV.{lvl.level}</span>
                  {achieved ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-sky-500" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </div>
                <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  {lvl.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {lvl.minSyllabusCompletionPercent}% syl ·{" "}
                  {lvl.minDemonstratedMasteryPercent}% mast
                </div>
              </div>
            );
          })}
        </div>

        {/* Anti-Gaming / Blocked Reason Banner */}
        {progression.blockedReason ? (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span>{progression.blockedReason}</span>
          </div>
        ) : null}

        {/* Current -> Next Level Checklist */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                {progression.nextRule
                  ? `Requirements for Level ${progression.nextRule.level} (${progression.nextRule.title})`
                  : "Maximum Academic Level Reached (MASTER)"}
              </h3>
              <span className="font-mono tabular-nums text-xs font-semibold text-sky-600 dark:text-sky-400">
                {progression.fulfilledRequirements.length}/
                {progression.requirementsChecklist.length} met
              </span>
            </div>

            <div className="space-y-2">
              {progression.requirementsChecklist.map((req) => (
                <div
                  key={req.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                    req.fulfilled
                      ? "bg-sky-500/8 border-sky-500/30"
                      : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {req.fulfilled ? (
                      <CheckCircle2 className="w-4 h-4 text-sky-500 shrink-0" />
                    ) : (
                      <CircleDashed className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      {req.label}
                    </span>
                  </div>
                  <div className="font-mono tabular-nums text-xs shrink-0 text-right">
                    <span
                      className={
                        req.fulfilled
                          ? "text-sky-600 dark:text-sky-400 font-semibold"
                          : "text-slate-700 dark:text-slate-300"
                      }
                    >
                      {req.currentValueLabel}
                    </span>{" "}
                    <span className="text-slate-400">/ {req.targetValueLabel}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Subject Coverage Contribution */}
          <div className="lg:col-span-6 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Subject-Wise Coverage Contribution (
              {progression.coveredSubjectsCount}/6 qualified)
            </h3>
            <div className="space-y-2">
              {progression.subjectContributions.map((sc) => {
                const theme = getSubjectVisualTheme(sc.subjectId);
                return (
                  <div
                    key={sc.subjectId}
                    className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className={`font-semibold ${theme.textClass}`}>
                        {sc.subjectName}
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        Syllabus {sc.syllabusCompletionPercent}% · Mastery{" "}
                        {sc.demonstratedMasteryPercent !== null
                          ? `${sc.demonstratedMasteryPercent}%`
                          : "Not enough data"}{" "}
                        ({sc.evidenceChapterCount} evidenced ch)
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                        sc.qualifiesForCoverage
                          ? "text-sky-600 dark:text-sky-400"
                          : "text-slate-400"
                      }`}
                    >
                      {sc.qualifiesForCoverage ? "Qualified" : "Pending"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Prerequisite Dependency Graph Manager + Progression History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-violet-500" />
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                  Prerequisite Dependency Graph (DAG)
                </h3>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Only verified rules lock dependent chapters. Cycles and placeholder auto-locks are blocked.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSyncVerifiedTemplates}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Sync CBSE NCERT Edges
            </button>
          </div>

          <form
            onSubmit={handleAddDependency}
            className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800"
          >
            <div>
              <label className="block text-xs font-medium mb-1">
                Prerequisite Chapter (Foundational)
              </label>
              <select
                value={prereqChapterId}
                onChange={(e) => setPrereqChapterId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {getSubjectById(c.subjectId, subjects).shortName}: {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Dependent Target Chapter
              </label>
              <select
                value={targetChapterId}
                onChange={(e) => setTargetChapterId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {getSubjectById(c.subjectId, subjects).shortName}: {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Required Foundational Concept
              </label>
              <input
                type="text"
                value={requiredConcept}
                onChange={(e) => setRequiredConcept(e.target.value)}
                placeholder="e.g., Chain rule & differentiation"
                className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1">Strength</label>
                <select
                  value={depStrength}
                  onChange={(e) =>
                    setDepStrength(e.target.value as DependencyStrength)
                  }
                  className="w-full px-2.5 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="required">Required (Lock)</option>
                  <option value="recommended">Recommended</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={depVerified}
                    onChange={(e) => setDepVerified(e.target.checked)}
                    className="accent-sky-600"
                  />
                  <span>Verified Rule</span>
                </label>
              </div>
            </div>

            <div className="sm:col-span-2 flex items-center justify-between gap-2">
              <input
                type="text"
                value={depReason}
                onChange={(e) => setDepReason(e.target.value)}
                placeholder="Why is this prerequisite required? (optional)"
                className="flex-1 px-2.5 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Edge</span>
              </button>
            </div>
          </form>

          {depFeedback ? (
            <div
              className={`p-3 rounded-xl border text-xs ${
                depFeedback.type === "error"
                  ? "bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300"
                  : "bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-200"
              }`}
            >
              {depFeedback.text}
            </div>
          ) : null}

          {dependencies.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No active prerequisite rules configured. Unverified or placeholder chapters remain open until you configure dependencies.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {dependencies.map((edge) => {
                const prereq = chaptersById.get(edge.prerequisiteChapterId);
                const target = chaptersById.get(edge.chapterId);
                return (
                  <div
                    key={edge.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {prereq?.title ?? edge.prerequisiteChapterId} →{" "}
                        {target?.title ?? edge.chapterId}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Concept: {edge.requiredConcept} ·{" "}
                        {edge.verified ? "Verified" : "Draft (Does not lock)"} ·{" "}
                        {edge.strength}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteChapterDependency(edge.id)}
                      aria-label="Remove dependency"
                      className="p-1.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Academic Progression History */}
        <section className="lg:col-span-5 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Academic Progression Log
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Preserved permanently across policy updates
              </p>
            </div>
            <History className="w-4 h-4 text-amber-500" />
          </div>

          {progressionHistory.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Currently at Level 1 ({progression.currentRule.title}). Level promotions appear here as you meet mastery and syllabus milestones.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {progressionHistory.map((h) => (
                <div key={h.id} className="py-3 first:pt-0 last:pb-0 space-y-1 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sky-700 dark:text-sky-400">
                      Promoted to Level {h.toLevel} ({h.toTitle})
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {h.achievedAt.slice(0, 10)}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Syllabus {h.syllabusCompletionPercent}% · Mastery{" "}
                    {h.demonstratedMasteryPercent !== null
                      ? `${h.demonstratedMasteryPercent}%`
                      : "N/A"}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Editable Progression Policy Modal */}
      {editingPolicy ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-xs"
          onClick={() => setEditingPolicy(false)}
        >
          <form
            onSubmit={handleSavePolicy}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-enter w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                  Configure Hybrid Progression Policy
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adjust thresholds safely — existing progression history and attempt records are preserved.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingPolicy(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {draftLevels
                .filter((l) => l.level > 1)
                .map((lvl) => (
                  <div
                    key={lvl.level}
                    className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-3"
                  >
                    <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Level {lvl.level} · {lvl.title}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Min Syllabus %
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={lvl.minSyllabusCompletionPercent}
                          onChange={(e) =>
                            setDraftLevels((prev) =>
                              prev.map((item) =>
                                item.level === lvl.level
                                  ? {
                                      ...item,
                                      minSyllabusCompletionPercent: Number(
                                        e.target.value
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Min Mastery %
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={lvl.minDemonstratedMasteryPercent}
                          onChange={(e) =>
                            setDraftLevels((prev) =>
                              prev.map((item) =>
                                item.level === lvl.level
                                  ? {
                                      ...item,
                                      minDemonstratedMasteryPercent: Number(
                                        e.target.value
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Subjects (1-6)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={6}
                          value={lvl.minSubjectCoverageCount}
                          onChange={(e) =>
                            setDraftLevels((prev) =>
                              prev.map((item) =>
                                item.level === lvl.level
                                  ? {
                                      ...item,
                                      minSubjectCoverageCount: Number(
                                        e.target.value
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Evidenced Ch.
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={lvl.minEvidenceChapters}
                          onChange={(e) =>
                            setDraftLevels((prev) =>
                              prev.map((item) =>
                                item.level === lvl.level
                                  ? {
                                      ...item,
                                      minEvidenceChapters: Number(e.target.value),
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1">
                          Assess Pass %
                        </label>
                        <input
                          type="number"
                          min={40}
                          max={95}
                          value={lvl.levelAssessmentPassPercent}
                          onChange={(e) =>
                            setDraftLevels((prev) =>
                              prev.map((item) =>
                                item.level === lvl.level
                                  ? {
                                      ...item,
                                      levelAssessmentPassPercent: Number(
                                        e.target.value
                                      ),
                                    }
                                  : item
                              )
                            )
                          }
                          className="w-full px-2 py-1.5 font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded"
                        />
                      </div>
                    </div>
                  </div>
                ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPolicy(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                Save Policy
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
