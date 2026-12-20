import React, { useMemo } from "react";
import { ArrowRight, Compass, ShieldCheck } from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import type { CompleteResetResult } from "../db/studyArcDb";
import { useStudyTasks, useXpTransactions } from "../hooks/useScopedQueries";
import type {
  AcademicLevelNumber,
  ActiveTab,
  ChapterRecord,
  CurriculumMetaRecord,
  ExamEventRecord,
  MistakeRecord,
  PracticeLogRecord,
  ProgressRecord,
  RevisionItemRecord,
  StudySessionLog,
  StudyTaskRecord,
  SubjectId,
  SubjectRecord,
  UserPreferences,
} from "../types";
import {
  getAchievements,
  getDaysUntilBoardExam,
  getOverallReadinessFromChapters,
  getRankForXp,
  getSubjectProgressStats,
  getTodayIso,
  toLocalIsoDate,
} from "../utils/gamification";
import {
  calculateStudyStreak,
  getWeeklyFocusMinutes,
} from "../utils/streakEngine";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { REWARD_RULES, getPlayerLevelInfo } from "../utils/xpEngine";
import { AcademicReadinessPanel } from "./overview/AcademicReadinessPanel";
import { DailyFocusSummary } from "./overview/DailyFocusSummary";
import { DatabaseBackupPanel } from "./overview/DatabaseBackupPanel";
import { PlayerProfileCard } from "./overview/PlayerProfileCard";
import { RevisionSummary } from "./overview/RevisionSummary";
import { SubjectProgressGrid } from "./overview/SubjectProgressGrid";
import { XPProgressPanel } from "./overview/XPProgressPanel";
import { WeakChaptersPanel } from "./WeakChaptersPanel";

interface OverviewViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  practiceLogs: PracticeLogRecord[];
  progress: ProgressRecord;
  preferences: UserPreferences;
  curriculumMeta?: CurriculumMetaRecord;
  pendingCurriculumUpdatesCount?: number;
  isRefreshingCurriculum?: boolean;
  onRefreshCurriculum?: () => Promise<void>;
  onSelectSubject: (subjectId: SubjectId) => void;
  onNavigateTab: (tab: ActiveTab) => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onStartFocusFromTask: (task: StudyTaskRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onStartLevelAssessment: (targetLevel: AcademicLevelNumber) => void;
  onUpdateExamDate: (date: string) => void;
  onUpdateDailyGoal: (minutes: number) => void;
  onUpdateStreakMinMinutes: (minutes: number) => void;
  onPreferencesRestored: (prefs: UserPreferences) => void;
  onResetApplication?: () => Promise<CompleteResetResult>;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  subjects,
  chapters,
  sessions,
  revisions,
  mistakes,
  exams,
  practiceLogs,
  progress,
  preferences,
  curriculumMeta,
  pendingCurriculumUpdatesCount = 0,
  isRefreshingCurriculum = false,
  onRefreshCurriculum,
  onSelectSubject,
  onNavigateTab,
  onStartFocusOnChapter,
  onStartFocusFromTask,
  onPracticeChapter,
  onStartLevelAssessment,
  onUpdateExamDate,
  onUpdateDailyGoal,
  onUpdateStreakMinMinutes,
  onPreferencesRestored,
  onResetApplication,
}) => {
  const tasks = useStudyTasks();
  const xpTransactions = useXpTransactions();

  const todayIso = getTodayIso();
  const readiness = getOverallReadinessFromChapters(subjects, chapters);
  const rank = getRankForXp(progress.xp);
  const nextRank = rank.nextXp !== null ? getRankForXp(rank.nextXp) : null;
  const levelInfo = getPlayerLevelInfo(progress.xp);
  const daysLeft = getDaysUntilBoardExam(preferences.boardExamDate);

  const streakMinMinutes = preferences.streakMinMinutes ?? 25;

  const streakResult = useMemo(
    () =>
      calculateStudyStreak({
        sessions,
        minDailyMinutes: streakMinMinutes,
        todayIso,
        previousLongestStreak: progress.longestStreakDays ?? progress.streakDays,
      }),
    [
      sessions,
      streakMinMinutes,
      todayIso,
      progress.longestStreakDays,
      progress.streakDays,
    ]
  );

  const weeklyFocus = useMemo(
    () => getWeeklyFocusMinutes(sessions, todayIso),
    [sessions, todayIso]
  );

  const todayMinutes = streakResult.todayMinutes;
  const totalFocusMinutes = useMemo(
    () => sessions.reduce((sum, s) => sum + s.minutes, 0),
    [sessions]
  );

  const dailyGoalPct = Math.min(
    100,
    Math.round((todayMinutes / Math.max(1, preferences.dailyGoalMinutes)) * 100)
  );
  const weeklyGoalTarget =
    preferences.dailyGoalMinutes * REWARD_RULES.weeklyGoalDaysMultiplier;
  const weeklyGoalPct = Math.min(
    100,
    Math.round((weeklyFocus.totalMinutes / Math.max(1, weeklyGoalTarget)) * 100)
  );

  const dailyGoalClaimed = useMemo(
    () =>
      xpTransactions.some((tx) => tx.sourceKey === `daily_goal:${todayIso}`),
    [xpTransactions, todayIso]
  );

  const weeklyGoalClaimed = useMemo(
    () =>
      xpTransactions.some(
        (tx) => tx.sourceKey === `weekly_goal:${weeklyFocus.weekStartIso}`
      ),
    [xpTransactions, weeklyFocus.weekStartIso]
  );

  const maxWeeklyMinutes = Math.max(
    preferences.dailyGoalMinutes,
    ...weeklyFocus.dailyBreakdown.map((d) => d.minutes),
    30
  );

  const todayTasks = useMemo(
    () =>
      tasks
        .filter((t) => t.plannedDate === todayIso)
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === "pending" ? -1 : 1;
          return b.createdAt.localeCompare(a.createdAt);
        }),
    [tasks, todayIso]
  );

  const overdueTasks = useMemo(
    () =>
      tasks.filter((t) => t.status === "pending" && t.plannedDate < todayIso),
    [tasks, todayIso]
  );

  const recommendedChapterRecord = useMemo(
    () =>
      snapshot.recommendedNextChapter
        ? chapters.find(
            (c) => c.id === snapshot.recommendedNextChapter?.chapterId
          ) ?? null
        : null,
    [snapshot.recommendedNextChapter, chapters]
  );

  const subjectSummaryMap = useMemo(
    () => new Map(snapshot.subjectSummaries.map((s) => [s.subject.id, s])),
    [snapshot.subjectSummaries]
  );

  const subjectOverview = useMemo(
    () =>
      subjects.map((subject) => ({
        subject,
        stats: getSubjectProgressStats(subject.id, chapters),
        theme: getSubjectVisualTheme(subject.id),
      })),
    [subjects, chapters]
  );

  const prioritySubjects = useMemo(
    () =>
      [...subjectOverview]
        .filter((item) => item.stats.percent < 100)
        .sort((a, b) => {
          if (a.stats.percent !== b.stats.percent) {
            return a.stats.percent - b.stats.percent;
          }
          if (a.stats.masteredChapters !== b.stats.masteredChapters) {
            return a.stats.masteredChapters - b.stats.masteredChapters;
          }
          return a.subject.order - b.subject.order;
        })
        .slice(0, 2),
    [subjectOverview]
  );

  const activeChapters = useMemo(
    () => chapters.filter((ch) => !ch.archived),
    [chapters]
  );

  const totalMasteredChapters = useMemo(
    () =>
      activeChapters.filter(
        (ch) => ch.status === "Mastered" || ch.progressPercent >= 100
      ).length,
    [activeChapters]
  );

  const achievements = useMemo(
    () =>
      getAchievements({
        xp: progress.xp,
        streakDays: Math.max(
          streakResult.currentStreak,
          streakResult.longestStreak
        ),
        totalFocusMinutes,
        masteredChapters: totalMasteredChapters,
        readinessPercent: readiness,
      }),
    [
      progress.xp,
      streakResult.currentStreak,
      streakResult.longestStreak,
      totalFocusMinutes,
      totalMasteredChapters,
      readiness,
    ]
  );

  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const placeholderCount = activeChapters.filter((c) => c.isPlaceholder).length;

  const recentLedger = useMemo(() => {
    if (xpTransactions.length > 0) {
      return [...xpTransactions]
        .sort((a, b) => {
          const cmp = b.createdAt.localeCompare(a.createdAt);
          return cmp !== 0 ? cmp : b.id.localeCompare(a.id);
        })
        .slice(0, 8)
        .map((tx) => ({
          id: tx.id,
          label: tx.label,
          detail: `${tx.detail} · ${tx.id}${tx.taskId ? ` · ${tx.taskId}` : ""} · ${toLocalIsoDate(tx.createdAt)}`,
          xp: tx.amount,
        }));
    }
    return progress.activities.slice(0, 8);
  }, [xpTransactions, progress.activities]);

  return (
    <div className="space-y-8">
      {/* Cinematic Command Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md">
        <div
          aria-hidden="true"
          className="absolute inset-0 hud-grid-overlay opacity-75 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-20 w-72 h-72 rounded-full bg-sky-500/10 dark:bg-sky-400/10 blur-3xl pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute -bottom-24 left-12 w-72 h-72 rounded-full bg-violet-500/10 dark:bg-violet-500/12 blur-3xl pointer-events-none"
        />

        <div className="relative p-6 sm:p-7 space-y-6">
          <PlayerProfileCard
            profileName={snapshot.profile.name}
            curriculumMeta={curriculumMeta}
            progress={progress}
            rank={rank}
            nextRank={nextRank}
            levelInfo={levelInfo}
            readiness={readiness}
            totalMasteredChapters={totalMasteredChapters}
            activeChapterCount={activeChapters.length}
            todayMinutes={todayMinutes}
            weeklyTotalMinutes={weeklyFocus.totalMinutes}
            totalFocusMinutes={totalFocusMinutes}
          />

          <DailyFocusSummary
            daysLeft={daysLeft}
            preferences={preferences}
            todayMinutes={todayMinutes}
            dailyGoalPct={dailyGoalPct}
            dailyGoalClaimed={dailyGoalClaimed}
            weeklyFocus={weeklyFocus}
            weeklyGoalTarget={weeklyGoalTarget}
            weeklyGoalPct={weeklyGoalPct}
            weeklyGoalClaimed={weeklyGoalClaimed}
            maxWeeklyMinutes={maxWeeklyMinutes}
            streakMinMinutes={streakMinMinutes}
            streakResult={streakResult}
            onUpdateExamDate={onUpdateExamDate}
            onUpdateDailyGoal={onUpdateDailyGoal}
            onUpdateStreakMinMinutes={onUpdateStreakMinMinutes}
          />
        </div>
      </section>

      {/* CBSE Curriculum Intelligence Status Strip */}
      {curriculumMeta ? (
        <section className="rounded-xl border border-slate-200/90 dark:border-slate-800/90 bg-white/90 dark:bg-[#0D1426]/85 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span
              className={`font-semibold ${
                curriculumMeta.connectionStatus === "connected"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : curriculumMeta.connectionStatus === "offline"
                    ? "text-amber-600 dark:text-amber-400"
                    : curriculumMeta.connectionStatus === "error"
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-slate-600 dark:text-slate-300"
              }`}
            >
              CBSE Sync:{" "}
              {curriculumMeta.connectionStatus === "connected"
                ? "Verified"
                : curriculumMeta.connectionStatus === "offline"
                  ? "Offline (Cached)"
                  : curriculumMeta.connectionStatus === "error"
                    ? "Error"
                    : "Not Checked"}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-mono text-slate-600 dark:text-slate-300">
              {curriculumMeta.academicYear} ·{" "}
              {curriculumMeta.localCurriculumVersion ?? "Placeholder baseline"}
            </span>
            {pendingCurriculumUpdatesCount > 0 ? (
              <>
                <span className="text-slate-400">·</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  {pendingCurriculumUpdatesCount} update
                  {pendingCurriculumUpdatesCount === 1 ? "" : "s"} awaiting
                  approval
                </span>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRefreshCurriculum ? (
              <button
                type="button"
                disabled={isRefreshingCurriculum}
                onClick={() => void onRefreshCurriculum()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {isRefreshingCurriculum ? "Checking..." : "Refresh CBSE"}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onNavigateTab("curriculum")}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              <span>
                {pendingCurriculumUpdatesCount > 0
                  ? "Review Updates"
                  : "Curriculum Monitor"}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      ) : null}

      <AcademicReadinessPanel
        snapshot={snapshot}
        subjects={subjects}
        recommendedChapterRecord={recommendedChapterRecord}
        onNavigateTab={onNavigateTab}
        onStartLevelAssessment={onStartLevelAssessment}
        onPracticeChapter={onPracticeChapter}
      />

      <RevisionSummary
        todayIso={todayIso}
        todayTasks={todayTasks}
        overdueTasksCount={overdueTasks.length}
        snapshot={snapshot}
        subjects={subjects}
        revisions={revisions}
        mistakes={mistakes}
        exams={exams}
        onNavigateTab={onNavigateTab}
        onStartFocusFromTask={onStartFocusFromTask}
        onPracticeChapter={onPracticeChapter}
      />

      <SubjectProgressGrid
        curriculumMeta={curriculumMeta}
        placeholderCount={placeholderCount}
        subjectOverview={subjectOverview}
        subjectSummaryMap={subjectSummaryMap}
        onSelectSubject={onSelectSubject}
      />

      {/* Priority Subject Diagnostics + Weak Chapter Analysis + Achievements + XP Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          <WeakChaptersPanel
            subjects={subjects}
            chapters={chapters}
            sessions={sessions}
            revisions={revisions}
            practiceLogs={practiceLogs}
            onStartFocusOnChapter={onStartFocusOnChapter}
            compact
          />

          {/* Priority Subject Diagnostics */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Priority Subject Diagnostics
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Lowest readiness subjects based on your current chapter
                  completion
                </p>
              </div>
              <Compass className="w-4 h-4 text-violet-500 dark:text-violet-400 shrink-0" />
            </div>

            {prioritySubjects.length === 0 ? (
              <div className="py-4 text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
                <span>All six subjects are at 100% completion.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {prioritySubjects.map(({ subject, stats, theme }) => {
                  const remaining = Math.max(
                    0,
                    stats.totalChapters - stats.masteredChapters
                  );
                  return (
                    <div
                      key={subject.id}
                      className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800/90 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-semibold ${theme.textClass}`}
                          >
                            {subject.name}
                          </span>
                          <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {stats.percent}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {remaining} {remaining === 1 ? "chapter" : "chapters"}{" "}
                          pending mastery
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectSubject(subject.id)}
                        className="inline-flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/90 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap"
                      >
                        <span>Focus {subject.shortName}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <XPProgressPanel
          achievements={achievements}
          unlockedCount={unlockedCount}
          xpTransactionCount={xpTransactions.length}
          recentLedger={recentLedger}
        />
      </div>

      <DatabaseBackupPanel
        progress={progress}
        preferences={preferences}
        chapterCount={chapters.length}
        taskCount={tasks.length}
        revisionCount={revisions.length}
        sessionCount={sessions.length}
        onPreferencesRestored={onPreferencesRestored}
        onResetApplication={onResetApplication}
      />
    </div>
  );
};
