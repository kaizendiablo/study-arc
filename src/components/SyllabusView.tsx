import React, { useMemo, useState } from "react";
import { Check, Play, Search, Sparkles } from "lucide-react";
import { CHAPTERS, SUBJECTS, getSubjectById } from "../data/curriculum";
import type {
  ChapterDef,
  ChapterMilestones,
  MilestoneKey,
  SubjectId,
} from "../types";
import {
  MILESTONE_LABELS,
  MILESTONE_XP,
  getChapterMasteryPercent,
} from "../utils/gamification";

interface SyllabusViewProps {
  selectedSubject: SubjectId | "all";
  onSelectSubject: (subject: SubjectId | "all") => void;
  progress: Record<string, ChapterMilestones>;
  onToggleMilestone: (chapter: ChapterDef, key: MilestoneKey) => void;
  onStartFocusOnChapter: (chapter: ChapterDef) => void;
  onAskAiOnChapter: (chapter: ChapterDef) => void;
}

type StatusFilter = "all" | "pending" | "in_progress" | "mastered";

export const SyllabusView: React.FC<SyllabusViewProps> = ({
  selectedSubject,
  onSelectSubject,
  progress,
  onToggleMilestone,
  onStartFocusOnChapter,
  onAskAiOnChapter,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CHAPTERS.filter((ch) => {
      if (selectedSubject !== "all" && ch.subjectId !== selectedSubject) {
        return false;
      }
      const mastery = getChapterMasteryPercent(progress[ch.id]);
      if (statusFilter === "pending" && mastery !== 0) return false;
      if (statusFilter === "in_progress" && (mastery === 0 || mastery === 100)) {
        return false;
      }
      if (statusFilter === "mastered" && mastery !== 100) return false;
      if (q) {
        const hay = `${ch.title} ${ch.unit} ${ch.keyTopics.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [selectedSubject, searchQuery, statusFilter, progress]);

  const milestoneKeys: MilestoneKey[] = ["concepts", "ncert", "pyqs"];

  return (
    <div className="space-y-6">
      {/* Filter Controls Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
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
          {SUBJECTS.map((subj) => (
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
              {subj.shortName}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chapters, NCERT topics, or units..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start sm:self-auto">
            {(
              [
                { id: "all", label: "All" },
                { id: "pending", label: "Not Started" },
                { id: "in_progress", label: "In Progress" },
                { id: "mastered", label: "Mastered" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Reference study structure and estimated marks weightage — verify chapters and exam blueprint against the latest official CBSE curriculum circular.
        </p>
      </div>

      {/* Chapter List */}
      {filteredChapters.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No matching chapters found
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try clearing your search query or switching the mastery filter.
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
            const subj = getSubjectById(chapter.subjectId);
            const m = progress[chapter.id] ?? {
              concepts: false,
              ncert: false,
              pyqs: false,
            };
            const masteryPct = getChapterMasteryPercent(m);

            return (
              <article
                key={chapter.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${subj.accentTextClass}`}>
                        {subj.name} ({subj.code})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{chapter.unit}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {chapter.marksWeight} Marks Weightage
                      </span>
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      {chapter.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Key NCERT topics: {chapter.keyTopics.join(" · ")}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {masteryPct}%
                    </span>
                    <button
                      type="button"
                      onClick={() => onStartFocusOnChapter(chapter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Start Focus</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onAskAiOnChapter(chapter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>AI Tutor & Quiz</span>
                    </button>
                  </div>
                </div>

                {/* 3 Interactive Mastery Milestones */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  {milestoneKeys.map((key) => {
                    const checked = m[key];
                    const xp = MILESTONE_XP[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onToggleMilestone(chapter, key)}
                        className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-colors ${
                          checked
                            ? "bg-teal-50/70 dark:bg-teal-950/30 border-teal-600/40 dark:border-teal-500/40 text-slate-900 dark:text-slate-100"
                            : "bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                              checked
                                ? "bg-teal-700 border-teal-700 text-white"
                                : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                            }`}
                          >
                            {checked ? <Check className="w-3 h-3 stroke-[2.5]" /> : null}
                          </span>
                          <span className="text-xs font-medium truncate">
                            {MILESTONE_LABELS[key]}
                          </span>
                        </div>
                        <span
                          className={`font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            checked
                              ? "text-teal-700 dark:text-teal-400"
                              : "text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          +{xp} XP
                        </span>
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
