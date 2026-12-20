import React from "react";
import {
  ArrowRight,
  GraduationCap,
  Sparkles,
  Unlock,
  User,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import { getSubjectById } from "../../data/curriculum";
import type {
  AcademicLevelNumber,
  ActiveTab,
  ChapterRecord,
  SubjectRecord,
} from "../../types";

interface AcademicReadinessPanelProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  recommendedChapterRecord: ChapterRecord | null;
  onNavigateTab: (tab: ActiveTab) => void;
  onStartLevelAssessment: (targetLevel: AcademicLevelNumber) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
}

export const AcademicReadinessPanel: React.FC<AcademicReadinessPanelProps> = ({
  snapshot,
  subjects,
  recommendedChapterRecord,
  onNavigateTab,
  onStartLevelAssessment,
  onPracticeChapter,
}) => {
  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Hybrid Academic Standing */}
      <div className="lg:col-span-5 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-700 dark:text-violet-400">
              <GraduationCap className="w-4 h-4" />
              <span>Hybrid Academic Standing</span>
            </div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 mt-1">
              Level {snapshot.progression.currentLevel} ·{" "}
              {snapshot.progression.currentRule.title}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {snapshot.progression.currentRule.subtitle} · Separate from RPG XP
              Rank
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("academic")}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
          >
            <span>Requirements</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Syllabus
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {snapshot.progression.syllabusCompletionPercent}%
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Mastery
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-sky-700 dark:text-sky-400 mt-0.5">
              {snapshot.progression.demonstratedMasteryPercent !== null
                ? `${snapshot.progression.demonstratedMasteryPercent}%`
                : "No data"}
            </div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Subjects
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {snapshot.progression.coveredSubjectsCount}/6
            </div>
          </div>
        </div>

        {snapshot.progression.nextRule ? (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                Next: Lv.{snapshot.progression.nextRule.level} ·{" "}
                {snapshot.progression.nextRule.title}
              </span>
              <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400 font-semibold">
                {snapshot.progression.progressTowardNextPercent}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-[width] duration-500"
                style={{
                  width: `${snapshot.progression.progressTowardNextPercent}%`,
                }}
              />
            </div>
            {snapshot.progression.blockedReason ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {snapshot.progression.blockedReason}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {snapshot.progression.nextRule.requiresLevelAssessment &&
              snapshot.progression.nextLevel ? (
                <button
                  type="button"
                  onClick={() =>
                    onStartLevelAssessment(snapshot.progression.nextLevel!)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 text-white active:scale-[0.98] transition-all"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>
                    Take Lv.{snapshot.progression.nextLevel} Assessment
                  </span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onNavigateTab("profile")}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <User className="w-3.5 h-3.5" />
                <span>Scholar Profile</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            Maximum hybrid academic level achieved. Keep maintaining accuracy
            and spaced reviews.
          </div>
        )}
      </div>

      {/* Recommended Next Chapter + Practice Performance Summary */}
      <div className="lg:col-span-7 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 flex flex-col justify-between gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400">
              <Sparkles className="w-4 h-4" />
              <span>Recommended Next Action & Practice Telemetry</span>
            </div>
            {snapshot.recommendedNextChapter ? (
              <>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 mt-1">
                  {snapshot.recommendedNextChapter.chapterTitle}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {
                    getSubjectById(
                      snapshot.recommendedNextChapter.subjectId,
                      subjects
                    ).name
                  }{" "}
                  · {snapshot.recommendedNextChapter.nextActionLabel} ·{" "}
                  {snapshot.recommendedNextChapter.recommendedQuestionCount} Qs
                  ({snapshot.recommendedNextChapter.recommendedDifficulty} ·{" "}
                  {snapshot.recommendedNextChapter.recommendedQuestionType})
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Add chapters or start Question Forge practice to generate
                adaptive recommendations.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab("questions")}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
          >
            <span>Question Forge</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {snapshot.recommendedNextChapter ? (
          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div>
                {snapshot.recommendedNextChapter.reasons[0] ??
                  "Selected by central academic priority scoring."}
              </div>
              {snapshot.recommendedNextChapter.topicsRequiringAttention.length >
              0 ? (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Focus topics:{" "}
                  {snapshot.recommendedNextChapter.topicsRequiringAttention
                    .slice(0, 3)
                    .join(", ")}
                </div>
              ) : null}
            </div>
            {recommendedChapterRecord ? (
              <button
                type="button"
                onClick={() =>
                  onPracticeChapter(
                    recommendedChapterRecord,
                    snapshot.recommendedNextChapter
                      ?.topicsRequiringAttention[0]
                  )
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Start Recommended Practice</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Questions Attempted
            </div>
            <div className="font-mono tabular-nums text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {snapshot.practiceSummary.totalQuestionsAttempted}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Overall Accuracy
            </div>
            <div className="font-mono tabular-nums text-base font-semibold text-sky-700 dark:text-sky-400 mt-0.5">
              {snapshot.practiceSummary.overallAccuracyPercent !== null
                ? `${snapshot.practiceSummary.overallAccuracyPercent}%`
                : "No data"}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Open Mistakes
            </div>
            <div className="font-mono tabular-nums text-base font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
              {snapshot.practiceSummary.uncorrectedMistakes}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Assessments Done
            </div>
            <div className="font-mono tabular-nums text-base font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
              {snapshot.practiceSummary.totalAssessmentsCompleted}
            </div>
          </div>
        </div>

        {snapshot.unlockNotifications.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
            <Unlock className="w-3.5 h-3.5 shrink-0" />
            <span>
              Recent unlock: {snapshot.unlockNotifications[0].chapter.title} (
              {snapshot.unlockNotifications[0].unlock.method.replace("_", " ")})
            </span>
          </div>
        ) : null}
      </div>
    </section>
  );
};
