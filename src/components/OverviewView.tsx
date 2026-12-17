import React from "react";
import { ArrowRight, BookOpen, Calendar, Flame, Play, Sparkles, Trophy } from "lucide-react";
import { CHAPTERS, SUBJECTS, getSubjectById } from "../data/curriculum";
import type { ChapterDef, StudyArcState, SubjectId } from "../types";
import {
  getChapterMasteryPercent,
  getDaysUntilBoardExam,
  getOverallReadiness,
  getRankForXp,
  getSubjectStats,
  getTodayIso,
  toLocalIsoDate,
} from "../utils/gamification";
import { ArcGauge } from "./ArcGauge";

interface OverviewViewProps {
  state: StudyArcState;
  onSelectSubject: (subjectId: SubjectId) => void;
  onStartFocusOnChapter: (chapter: ChapterDef) => void;
  onAskAiOnChapter: (chapter: ChapterDef) => void;
  onUpdateExamDate: (date: string) => void;
  onUpdateDailyGoal: (minutes: number) => void;
  onClearDemoProgress: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  onSelectSubject,
  onStartFocusOnChapter,
  onAskAiOnChapter,
  onUpdateExamDate,
  onUpdateDailyGoal,
  onClearDemoProgress,
}) => {
  const readiness = getOverallReadiness(state.progress);
  const rank = getRankForXp(state.xp);
  const daysLeft = getDaysUntilBoardExam(state.boardExamDate);

  const todayIso = getTodayIso();
  const todayMinutes = state.sessions
    .filter((s) => toLocalIsoDate(s.completedAt) === todayIso)
    .reduce((sum, s) => sum + s.minutes, 0);
  const dailyGoalPct = Math.min(
    100,
    Math.round((todayMinutes / Math.max(1, state.dailyGoalMinutes)) * 100)
  );

  // Build smart revision queue: high marks-weight chapters that aren't 100% mastered yet
  const revisionQueue = [...CHAPTERS]
    .filter((ch) => getChapterMasteryPercent(state.progress[ch.id]) < 100)
    .sort((a, b) => {
      const mA = getChapterMasteryPercent(state.progress[a.id]);
      const mB = getChapterMasteryPercent(state.progress[b.id]);
      if (mA !== mB) return mA - mB;
      return b.marksWeight - a.marksWeight;
    })
    .slice(0, 5);

  const xpToNext =
    rank.nextXp === null ? 0 : Math.max(0, rank.nextXp - state.xp);
  const rankProgressPct =
    rank.nextXp === null
      ? 100
      : Math.min(
          100,
          Math.round(
            ((state.xp - rank.minXp) / (rank.nextXp - rank.minXp)) * 100
          )
        );

  return (
    <div className="space-y-8">
      {state.isDemoSeeded ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200">
          <span>
            <strong>Demo data active:</strong> Starting XP (165 XP), 1-day streak, 3 sample chapter steps, and 1 sample focus session are pre-loaded for preview.
          </span>
          <button
            type="button"
            onClick={onClearDemoProgress}
            className="font-medium underline underline-offset-2 hover:text-amber-950 dark:hover:text-amber-100 whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Reset to 0 XP
          </button>
        </div>
      ) : null}

      {/* Hero Summary Row */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 flex items-center gap-6">
            <ArcGauge
              percent={readiness}
              size={128}
              strokeWidth={10}
              strokeClass="stroke-teal-600 dark:stroke-teal-400"
              label={`${readiness}%`}
              sublabel="Board Arc"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                CBSE Class 12 · Overall Readiness
              </p>
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1 text-balance">
                {rank.title} Tier
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {state.xp} XP
                </span>
                {rank.nextXp !== null ? (
                  <>
                    {" "}
                    · <span className="font-mono tabular-nums">{xpToNext} XP</span> to{" "}
                    {getRankForXp(rank.nextXp).title}
                  </>
                ) : (
                  " · Maximum Rank Reached"
                )}
              </p>
              <div className="w-full max-w-xs h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full mt-3 overflow-hidden">
                <div
                  className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-300"
                  style={{ width: `${rankProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 lg:pt-0 lg:border-l border-slate-200 dark:border-slate-800 lg:pl-8">
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Board Countdown</span>
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {daysLeft} days
              </div>
              <label className="mt-2 block">
                <span className="sr-only">Target Board Exam Date</span>
                <input
                  type="date"
                  value={state.boardExamDate}
                  onChange={(e) => e.target.value && onUpdateExamDate(e.target.value)}
                  className="w-full text-xs font-mono text-slate-600 dark:text-slate-300 bg-transparent border-b border-slate-300 dark:border-slate-700 py-0.5 focus:outline-none focus:border-teal-600"
                />
              </label>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Custom target date · verify official CBSE datesheet
              </p>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Daily Focus Goal</span>
                <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {todayMinutes} / {state.dailyGoalMinutes}m
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">{dailyGoalPct}% today</span>
                <select
                  aria-label="Daily focus goal minutes"
                  value={state.dailyGoalMinutes}
                  onChange={(e) => onUpdateDailyGoal(Number(e.target.value))}
                  className="bg-transparent border-b border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none"
                >
                  <option value={60}>60m</option>
                  <option value={90}>90m</option>
                  <option value={120}>120m</option>
                  <option value={180}>180m</option>
                  <option value={240}>240m</option>
                </select>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Study Streak</span>
                <Flame className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="mt-2 font-mono tabular-nums text-2xl font-semibold text-slate-900 dark:text-slate-100">
                {state.streakDays} {state.streakDays === 1 ? "day" : "days"}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Complete a chapter milestone or focus block daily
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Subject Mastery Arcs */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Subject Mastery Arcs
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Reference study units for PCM, Computer Science, English Core and Physical Education (verify against official CBSE syllabus)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {SUBJECTS.map((subject) => {
            const stats = getSubjectStats(subject.id, state.progress);
            return (
              <button
                key={subject.id}
                type="button"
                onClick={() => onSelectSubject(subject.id)}
                className="group text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-5 transition-colors flex items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Code {subject.code} · {subject.theoryMarks}+{subject.practicalMarks} Marks
                  </div>
                  <div className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {subject.name}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    {stats.masteredChapters}/{stats.totalChapters} chapters mastered ·{" "}
                    {stats.completedMilestones}/{stats.totalMilestones} steps
                  </div>
                  <div className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 pt-1">
                    <span>Open syllabus</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </div>
                <ArcGauge
                  percent={stats.percent}
                  size={84}
                  strokeWidth={7}
                  strokeClass={subject.accentStrokeClass}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Priority Revision Queue + Recent XP Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Recommended Study Queue
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Prioritized by high CBSE board weightage and pending milestones
              </p>
            </div>
          </div>

          {revisionQueue.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              All chapters across all 6 subjects are 100% mastered. Use the AI Lab for timed board mock drills.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {revisionQueue.map((chapter) => {
                const subj = getSubjectById(chapter.subjectId);
                const mastery = getChapterMasteryPercent(state.progress[chapter.id]);
                return (
                  <div
                    key={chapter.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className={`font-medium ${subj.accentTextClass}`}>
                          {subj.shortName}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {chapter.marksWeight} marks
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{mastery}% done</span>
                      </div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate mt-0.5">
                        {chapter.title}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onStartFocusOnChapter(chapter)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        <span>Focus</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onAskAiOnChapter(chapter)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Practice</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent XP Ledger
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Completed milestones, focus sessions, and AI quizzes
            </p>
          </div>

          {state.activities.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              <BookOpen className="w-5 h-5 mx-auto mb-2 text-slate-400" />
              No XP logged yet. Check off a chapter milestone to start your streak.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {state.activities.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.label}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {item.detail}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap shrink-0">
                    +{item.xp} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
