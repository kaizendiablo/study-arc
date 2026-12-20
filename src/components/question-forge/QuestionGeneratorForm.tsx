import React from "react";
import { FilePlus2, Play, Sparkles } from "lucide-react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import {
  ALL_QUESTION_CATEGORIES,
  ALL_QUESTION_DIFFICULTIES,
} from "../../questions/questionRepository";
import type {
  AcademicLevelNumber,
  AssessmentMode,
  ChapterRecord,
  QuestionCategory,
  QuestionDifficulty,
  SubjectId,
  SubjectRecord,
} from "../../types";

const PRACTICE_MODES: Array<{
  id: AssessmentMode;
  label: string;
  desc: string;
}> = [
  {
    id: "chapter_practice",
    label: "Chapter Practice",
    desc: "Targeted practice anchored to a single chapter",
  },
  {
    id: "topic_practice",
    label: "Topic Practice",
    desc: "Narrow down to a weak or specific sub-topic",
  },
  {
    id: "mixed_practice",
    label: "Mixed Subject",
    desc: "Cross-chapter mixed drill across a subject",
  },
  {
    id: "timed_practice",
    label: "Timed Practice",
    desc: "Countdown timer simulating board pacing",
  },
  {
    id: "diagnostic",
    label: "Diagnostic Check",
    desc: "Conceptual readiness diagnostic",
  },
  {
    id: "level_assessment",
    label: "Level Assessment",
    desc: "Qualification check for Hybrid Academic Level",
  },
];

interface QuestionGeneratorFormProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  scopedChapters: ChapterRecord[];
  activeChapter: ChapterRecord | undefined;
  mode: AssessmentMode;
  subjectFilter: SubjectId | "all";
  categoryFilter: QuestionCategory | "Mixed";
  difficultyFilter: QuestionDifficulty | "Mixed";
  topicQuery: string;
  questionCount: number;
  timedMinutes: number;
  targetLevel: AcademicLevelNumber;
  bookmarkedOnly: boolean;
  filteredBankCount: number;
  isGenerating: boolean;
  sessionNotice: string | null;
  onModeChange: (mode: AssessmentMode) => void;
  onSubjectChange: (subjectId: SubjectId | "all", firstChapterId: string) => void;
  onChapterChange: (chapterId: string) => void;
  onCategoryChange: (cat: QuestionCategory | "Mixed") => void;
  onDifficultyChange: (diff: QuestionDifficulty | "Mixed") => void;
  onTopicChange: (topic: string) => void;
  onCountChange: (count: number) => void;
  onTimedMinutesChange: (mins: number) => void;
  onTargetLevelChange: (level: AcademicLevelNumber) => void;
  onBookmarkedOnlyChange: (checked: boolean) => void;
  onOpenAddQuestion: () => void;
  onLaunchSession: (useAi: boolean) => void;
}

export const QuestionGeneratorForm: React.FC<QuestionGeneratorFormProps> = ({
  snapshot,
  subjects,
  chapters,
  scopedChapters,
  activeChapter,
  mode,
  subjectFilter,
  categoryFilter,
  difficultyFilter,
  topicQuery,
  questionCount,
  timedMinutes,
  targetLevel,
  bookmarkedOnly,
  filteredBankCount,
  isGenerating,
  sessionNotice,
  onModeChange,
  onSubjectChange,
  onChapterChange,
  onCategoryChange,
  onDifficultyChange,
  onTopicChange,
  onCountChange,
  onTimedMinutesChange,
  onTargetLevelChange,
  onBookmarkedOnlyChange,
  onOpenAddQuestion,
  onLaunchSession,
}) => {
  return (
    <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* 6 Practice Modes */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {PRACTICE_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => onModeChange(m.id)}
            className={`p-3 rounded-xl border text-left transition-colors ${
              mode === m.id
                ? "bg-sky-500/12 border-sky-500/50 text-slate-900 dark:text-slate-50"
                : "bg-slate-50/80 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700"
            }`}
          >
            <div className="text-xs font-semibold">{m.label}</div>
            <div className="text-[11px] opacity-80 mt-0.5 line-clamp-2">
              {m.desc}
            </div>
          </button>
        ))}
      </div>

      {/* Filters Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Subject
          </label>
          <select
            value={subjectFilter}
            disabled={mode === "level_assessment"}
            onChange={(e) => {
              const val = e.target.value as SubjectId | "all";
              const first =
                val !== "all"
                  ? chapters.find((c) => c.subjectId === val)?.id ?? ""
                  : "";
              onSubjectChange(val, first);
            }}
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          >
            <option value="all">All 6 Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            {mode === "level_assessment" ? "Target Academic Level" : "Chapter"}
          </label>
          {mode === "level_assessment" ? (
            <select
              value={targetLevel}
              onChange={(e) =>
                onTargetLevelChange(Number(e.target.value) as AcademicLevelNumber)
              }
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {snapshot.policy.levels
                .filter((l) => l.level >= 2)
                .map((l) => (
                  <option key={l.level} value={l.level}>
                    Level {l.level}: {l.title} (Pass{" "}
                    {l.levelAssessmentPassPercent}%+)
                  </option>
                ))}
            </select>
          ) : (
            <select
              value={activeChapter?.id ?? ""}
              onChange={(e) => onChapterChange(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {scopedChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Category
          </label>
          <select
            value={categoryFilter}
            onChange={(e) =>
              onCategoryChange(e.target.value as QuestionCategory | "Mixed")
            }
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          >
            <option value="Mixed">Mixed Categories</option>
            {ALL_QUESTION_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Difficulty
          </label>
          <select
            value={difficultyFilter}
            onChange={(e) =>
              onDifficultyChange(e.target.value as QuestionDifficulty | "Mixed")
            }
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          >
            <option value="Mixed">Mixed Difficulty</option>
            {ALL_QUESTION_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-5">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Topic Focus (optional)
          </label>
          <input
            type="text"
            value={topicQuery}
            onChange={(e) => onTopicChange(e.target.value)}
            placeholder="e.g., Gauss Law, Nernst Equation, Stack..."
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
            Count
          </label>
          <select
            value={questionCount}
            onChange={(e) => onCountChange(Number(e.target.value))}
            className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
          >
            {[2, 4, 6, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n} Qs
              </option>
            ))}
          </select>
        </div>

        {mode === "timed_practice" || mode === "level_assessment" ? (
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Timer (min)
            </label>
            <input
              type="number"
              min={5}
              max={90}
              value={timedMinutes}
              onChange={(e) =>
                onTimedMinutesChange(
                  Math.max(5, Math.min(90, Number(e.target.value) || 15))
                )
              }
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>
        ) : (
          <div className="sm:col-span-2 flex items-center pb-2">
            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={bookmarkedOnly}
                onChange={(e) => onBookmarkedOnlyChange(e.target.checked)}
                className="accent-sky-600"
              />
              <span>Bookmarked</span>
            </label>
          </div>
        )}

        <div className="sm:col-span-3 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onOpenAddQuestion}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Add Custom / PYQ</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Bank ready:{" "}
          <span className="font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
            {filteredBankCount} matching item
            {filteredBankCount === 1 ? "" : "s"}
          </span>{" "}
          · AI items are labeled{" "}
          <span className="font-medium">AI-Generated</span> and never disguised
          as official CBSE PYQs.
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onLaunchSession(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Start Offline / Bank Set</span>
          </button>

          <button
            type="button"
            disabled={isGenerating}
            onClick={() => onLaunchSession(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isGenerating ? "Preparing..." : "Generate AI Practice Set"}
            </span>
          </button>
        </div>
      </div>

      {sessionNotice ? (
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-xs text-sky-900 dark:text-sky-200">
          {sessionNotice}
        </div>
      ) : null}
    </section>
  );
};
