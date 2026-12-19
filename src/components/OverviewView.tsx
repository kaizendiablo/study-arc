import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Compass,
  Database,
  Download,
  Flame,
  GraduationCap,
  ListChecks,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trophy,
  Unlock,
  Upload,
  User,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, getSubjectById } from "../data/curriculum";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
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
  XpTransactionRecord,
} from "../types";
import {
  type CompleteResetResult,
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  toggleStudyTaskComplete,
  validateBackupPayload,
} from "../db/studyArcDb";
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
import {
  REWARD_RULES,
  calculateTaskCompletionXp,
  getPlayerLevelInfo,
} from "../utils/xpEngine";
import { ArcGauge } from "./ArcGauge";
import { DailyRevisionBlock } from "./DailyRevisionBlock";
import { RankEmblem } from "./RankEmblem";
import { WeakChaptersPanel } from "./WeakChaptersPanel";

interface OverviewViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  tasks: StudyTaskRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  xpTransactions: XpTransactionRecord[];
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

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  subjects,
  chapters,
  sessions,
  tasks,
  revisions,
  mistakes,
  exams,
  xpTransactions,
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const resettingRef = useRef(false);
  const [togglingTaskIds, setTogglingTaskIds] = useState<Set<string>>(
    () => new Set()
  );
  const togglingTasksRef = useRef<Set<string>>(new Set());

  const handleToggleTodayTask = async (taskId: string) => {
    if (togglingTasksRef.current.has(taskId)) return;
    togglingTasksRef.current.add(taskId);
    setTogglingTaskIds((prev) => new Set(prev).add(taskId));
    try {
      await toggleStudyTaskComplete(taskId);
    } finally {
      togglingTasksRef.current.delete(taskId);
      setTogglingTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });
    }
  };

  useEffect(() => {
    if (!confirmReset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !resettingRef.current) {
        setResetModalError(null);
        setConfirmReset(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmReset]);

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
    [sessions, streakMinMinutes, todayIso, progress.longestStreakDays, progress.streakDays]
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
      xpTransactions.some(
        (tx) => tx.sourceKey === `daily_goal:${todayIso}`
      ),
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

  // Today's planned tasks + overdue count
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
        ? chapters.find((c) => c.id === snapshot.recommendedNextChapter?.chapterId) ??
          null
        : null,
    [snapshot.recommendedNextChapter, chapters]
  );

  const subjectSummaryMap = useMemo(
    () => new Map(snapshot.subjectSummaries.map((s) => [s.subject.id, s])),
    [snapshot.subjectSummaries]
  );

  // Subject stats + weak-subject diagnostic computed strictly from real chapters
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
        streakDays: Math.max(streakResult.currentStreak, streakResult.longestStreak),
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

  const handleExportJson = async () => {
    try {
      const backup = await exportBackupData(preferences);
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `study-arc-backup-${getTodayIso()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        type: "success",
        message: `Exported ${backup.data.chapters.length} chapters, ${backup.data.studyTasks?.length ?? 0} tasks, ${backup.data.revisionItems?.length ?? 0} revisions, and ${backup.data.studySessions.length} sessions.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to export backup JSON.",
      });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const validation = validateBackupPayload(parsed);
      if (!validation.valid) {
        setBackupFeedback({ type: "error", message: validation.error });
        return;
      }

      const restoredPrefs = await importBackupData(validation.backup);
      onPreferencesRestored(restoredPrefs);
      setBackupFeedback({
        type: "success",
        message: `Restored ${validation.backup.data.chapters.length} chapters, ${validation.backup.data.studyTasks?.length ?? 0} tasks, ${validation.backup.data.revisionItems?.length ?? 0} revisions, and ${validation.backup.data.progress.xp} XP.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        message:
          err instanceof Error
            ? `Invalid backup file: ${err.message}`
            : "Could not parse backup JSON.",
      });
    }
  };

  const handleResetDatabase = async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setIsResetting(true);
    setResetModalError(null);
    setBackupFeedback(null);

    try {
      if (onResetApplication) {
        await onResetApplication();
        setConfirmReset(false);
      } else {
        const result = await resetDatabaseToCleanPlaceholders();
        onPreferencesRestored(result.defaultPreferences);
        setConfirmReset(false);
        setBackupFeedback({
          type: "success",
          message:
            result.preservedOfficialChaptersCount > 0
              ? `Complete reset finished: cleared all personal records (0 XP) and preserved ${result.preservedOfficialChaptersCount} verified official CBSE chapters.`
              : `Complete reset finished: cleared all personal records (0 XP) and restored ${result.restoredChaptersCount} clean starter chapters.`,
        });
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to reset database.";
      setResetModalError(errorMessage);
      setBackupFeedback({
        type: "error",
        message: `Reset did not complete: ${errorMessage}`,
      });
    } finally {
      resettingRef.current = false;
      setIsResetting(false);
    }
  };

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
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left: Greeting + Level, Rank & Animated XP Progression */}
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                  {curriculumMeta?.academicYear || ACADEMIC_YEAR} Academic Command Centre · Offline IndexedDB
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                  {getTimeGreeting()}, {snapshot.profile.name || rank.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
                  Execute your daily study tasks, build real focus streaks, and track demonstrated mastery across all six Class 12 subjects.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-1">
                <div className="flex items-center gap-3.5 shrink-0">
                  <RankEmblem level={rank.level} size={48} />
                  <div>
                    <div className="text-xs font-mono tabular-nums font-medium text-sky-700 dark:text-sky-400">
                      Level {levelInfo.level} · Tier {rank.level}
                    </div>
                    <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {rank.title} · {rank.subtitle}
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-0 sm:pl-4 sm:border-l border-slate-200 dark:border-slate-800/90 space-y-2">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      {progress.xp} XP
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {levelInfo.xpNeededForNext} XP to Lv.{levelInfo.level + 1}
                      {nextRank
                        ? ` · ${Math.max(0, nextRank.minXp - progress.xp)} XP to ${nextRank.title}`
                        : ""}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-900/90 rounded-full overflow-hidden border border-slate-200/70 dark:border-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 via-violet-500 to-amber-400 transition-[width] duration-500 ease-out"
                      style={{ width: `${levelInfo.progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Overall Board Arc Gauge */}
            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:justify-end items-center gap-6 lg:border-l border-slate-200/80 dark:border-slate-800/80 lg:pl-8">
              <ArcGauge
                percent={readiness}
                size={146}
                strokeWidth={11}
                accentHex="#38BDF8"
                secondaryHex="#8B5CF6"
                showTicks
                label={`${readiness}%`}
                sublabel="Board Arc"
                valueClassName="font-mono tabular-nums font-bold text-2xl text-slate-900 dark:text-slate-50 leading-none"
              />
              <div className="space-y-2.5 text-center sm:text-left">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Chapters Mastered
                  </div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {totalMasteredChapters} / {activeChapters.length}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Focus Today / Week / Total
                  </div>
                  <div className="font-mono tabular-nums text-sm font-semibold text-sky-700 dark:text-sky-400">
                    {todayMinutes}m / {weeklyFocus.totalMinutes}m / {totalFocusMinutes}m
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3-Column Tactical Metrics Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-5 border-t border-slate-200/80 dark:border-slate-800/80">
            {/* Board Countdown */}
            <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Board Countdown</span>
                <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              </div>
              <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
                {daysLeft} days
              </div>
              <div className="space-y-1">
                <label className="block">
                  <span className="sr-only">Target Board Exam Date</span>
                  <input
                    type="date"
                    value={preferences.boardExamDate}
                    onChange={(e) => e.target.value && onUpdateExamDate(e.target.value)}
                    className="w-full text-xs font-mono text-slate-700 dark:text-slate-300 bg-transparent border-b border-slate-300 dark:border-slate-700 py-1 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Custom target date · verify official CBSE datesheet
                </p>
              </div>
            </div>

            {/* Daily & Weekly Study Goals + 7-Day Activity Bars */}
            <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Today&apos;s & Weekly Goals</span>
                <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {todayMinutes} / {preferences.dailyGoalMinutes}m
                </span>
                <select
                  aria-label="Daily focus goal minutes"
                  value={preferences.dailyGoalMinutes}
                  onChange={(e) => onUpdateDailyGoal(Number(e.target.value))}
                  className="bg-transparent border-b border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-sky-500"
                >
                  <option value={60}>60m</option>
                  <option value={90}>90m</option>
                  <option value={120}>120m</option>
                  <option value={180}>180m</option>
                  <option value={240}>240m</option>
                </select>
              </div>

              <div className="space-y-1 text-[11px] font-mono tabular-nums">
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>
                    Daily ({dailyGoalPct}%) {dailyGoalClaimed ? "· +50 XP claimed" : "· +50 XP goal"}
                  </span>
                  <span
                    className={
                      weeklyGoalClaimed
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-slate-500 dark:text-slate-400"
                    }
                  >
                    Week: {weeklyFocus.totalMinutes}/{weeklyGoalTarget}m ({weeklyGoalPct}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-500 to-violet-500 transition-[width] duration-500"
                    style={{ width: `${dailyGoalPct}%` }}
                  />
                </div>
              </div>

              {/* Mon-Sun real focus bar chart */}
              <div className="pt-1">
                <div className="flex items-end justify-between gap-1.5 h-8">
                  {weeklyFocus.dailyBreakdown.map((day) => {
                    const barPct =
                      day.minutes === 0
                        ? 8
                        : Math.max(
                            16,
                            Math.round((day.minutes / maxWeeklyMinutes) * 100)
                          );
                    return (
                      <div
                        key={day.iso}
                        title={`${day.iso}: ${day.minutes}m`}
                        className="flex-1 flex flex-col items-center justify-end gap-1 h-full"
                      >
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`w-full rounded-sm transition-[height] duration-300 ${
                              day.minutes > 0
                                ? day.isToday
                                  ? "bg-gradient-to-t from-sky-500 to-violet-400"
                                  : "bg-sky-500/60 dark:bg-sky-400/55"
                                : "bg-slate-200 dark:bg-slate-800"
                            }`}
                            style={{ height: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Real Study Streak Matrix */}
            <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Study Streak (Min {streakMinMinutes}m/day)</span>
                <Flame className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
                    {streakResult.currentStreak}{" "}
                    {streakResult.currentStreak === 1 ? "day" : "days"}
                  </span>
                  <span className="ml-2 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    Best: {streakResult.longestStreak}d
                  </span>
                </div>
                <select
                  aria-label="Minimum daily focus minutes for streak"
                  value={streakMinMinutes}
                  onChange={(e) => onUpdateStreakMinMinutes(Number(e.target.value))}
                  className="bg-transparent border-b border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-sky-500"
                >
                  <option value={15}>15m min</option>
                  <option value={25}>25m min</option>
                  <option value={45}>45m min</option>
                  <option value={60}>60m min</option>
                </select>
              </div>
              <div className="text-[11px] font-medium">
                {streakResult.todayQualified ? (
                  <span className="text-amber-600 dark:text-amber-400">
                    Today qualified ({todayMinutes}/{streakMinMinutes}m)
                  </span>
                ) : (
                  <span className="text-slate-500 dark:text-slate-400">
                    {todayMinutes}/{streakMinMinutes}m logged today toward streak
                  </span>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1.5 pt-0.5">
                {weeklyFocus.dailyBreakdown.map((day) => {
                  const qualified = streakResult.qualifyingDates.has(day.iso);
                  return (
                    <div
                      key={day.iso}
                      title={`${day.iso}: ${day.minutes}m`}
                      className="flex flex-col items-center gap-1"
                    >
                      <div
                        className={`w-full h-3 rounded-sm border transition-colors ${
                          qualified
                            ? "bg-amber-500/85 dark:bg-amber-400/85 border-amber-400/60"
                            : day.minutes > 0
                              ? "bg-sky-500/35 dark:bg-sky-400/30 border-sky-400/40"
                              : day.isToday
                                ? "bg-slate-200/80 dark:bg-slate-800/90 border-sky-500/50"
                                : "bg-slate-200/60 dark:bg-slate-800/70 border-transparent"
                        }`}
                      />
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {day.label.slice(0, 1)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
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
                  {pendingCurriculumUpdatesCount === 1 ? "" : "s"} awaiting approval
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
              <span>{pendingCurriculumUpdatesCount > 0 ? "Review Updates" : "Curriculum Monitor"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>
      ) : null}

      {/* Adaptive Intelligence HUD: Hybrid Academic Level + Recommended Next Action + Practice Summary */}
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
                {snapshot.progression.currentRule.subtitle} · Separate from RPG XP Rank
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
                  style={{ width: `${snapshot.progression.progressTowardNextPercent}%` }}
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
                    <span>Take Lv.{snapshot.progression.nextLevel} Assessment</span>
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
              Maximum hybrid academic level achieved. Keep maintaining accuracy and spaced reviews.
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
                    {getSubjectById(snapshot.recommendedNextChapter.subjectId, subjects).name} ·{" "}
                    {snapshot.recommendedNextChapter.nextActionLabel} ·{" "}
                    {snapshot.recommendedNextChapter.recommendedQuestionCount} Qs (
                    {snapshot.recommendedNextChapter.recommendedDifficulty} ·{" "}
                    {snapshot.recommendedNextChapter.recommendedQuestionType})
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Add chapters or start Question Forge practice to generate adaptive recommendations.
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
                {snapshot.recommendedNextChapter.topicsRequiringAttention.length > 0 ? (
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
                      snapshot.recommendedNextChapter?.topicsRequiringAttention[0]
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
                Recent unlock:{" "}
                {snapshot.unlockNotifications[0].chapter.title} (
                {snapshot.unlockNotifications[0].unlock.method.replace("_", " ")})
              </span>
            </div>
          ) : null}
        </div>
      </section>

      {/* Today's Planned Tasks & Permanent Daily Revision Block */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Today's Planned Study Tasks */}
        <section className="lg:col-span-6 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Today&apos;s Planned Tasks
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {todayIso} ·{" "}
                {overdueTasks.length > 0 ? (
                  <span className="text-rose-600 dark:text-rose-400 font-medium">
                    {overdueTasks.length} overdue in Planner
                  </span>
                ) : (
                  "No overdue tasks"
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab("planner")}
              className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              <span>Open Planner</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {todayTasks.length === 0 ? (
            <div className="py-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
              <ListChecks className="w-5 h-5 mx-auto text-slate-400" />
              <p>No study tasks scheduled for today ({todayIso}).</p>
              <button
                type="button"
                onClick={() => onNavigateTab("planner")}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Plan Today&apos;s Study Block
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {todayTasks.slice(0, 5).map((task) => {
                const subj = getSubjectById(task.subjectId, subjects);
                const theme = getSubjectVisualTheme(task.subjectId);
                const xpReward =
                  task.status === "completed" &&
                  typeof task.xpAwardedAmount === "number" &&
                  task.xpAwardedAmount > 0
                    ? task.xpAwardedAmount
                    : calculateTaskCompletionXp(task.priority);
                const isToggling = togglingTaskIds.has(task.id);
                return (
                  <div
                    key={task.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={isToggling}
                        onClick={() => handleToggleTodayTask(task.id)}
                        aria-label={`Toggle ${task.title}`}
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                          task.status === "completed"
                            ? "bg-sky-600 border-sky-600 text-white"
                            : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                        }`}
                      >
                        {task.status === "completed" ? (
                          <Check className="w-3 h-3 stroke-[2.5]" />
                        ) : null}
                      </button>
                      <div className="min-w-0">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${theme.textClass}`}>
                            {subj.shortName}
                          </span>{" "}
                          · {task.priority} · {task.plannedMinutes}m · +{xpReward} XP
                        </div>
                        <div
                          className={`text-sm font-medium truncate ${
                            task.status === "completed"
                              ? "line-through text-slate-400 dark:text-slate-500"
                              : "text-slate-900 dark:text-slate-100"
                          }`}
                        >
                          {task.title}
                        </div>
                      </div>
                    </div>
                    {task.status === "pending" ? (
                      <button
                        type="button"
                        onClick={() => onStartFocusFromTask(task)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        <span>Focus</span>
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Permanent Daily Revision Block */}
        <div className="lg:col-span-6">
          <DailyRevisionBlock
            snapshot={snapshot}
            subjects={subjects}
            revisions={revisions}
            mistakes={mistakes}
            exams={exams}
            compact
            onPracticeChapter={onPracticeChapter}
            onOpenRevisionsTab={() => onNavigateTab("revisions")}
          />
        </div>
      </div>

      {/* Subject Mastery Arcs */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Subject Mastery Arcs
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {curriculumMeta?.academicYear || ACADEMIC_YEAR} · Live IndexedDB mastery across all six subjects
              {placeholderCount > 0
                ? ` (${placeholderCount} placeholder ${placeholderCount === 1 ? "slot" : "slots"})`
                : ""}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {subjectOverview.map(({ subject, stats, theme }) => (
            <button
              key={subject.id}
              type="button"
              onClick={() => onSelectSubject(subject.id)}
              className={`group text-left bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${theme.hoverBorderClass} ${theme.glowClass}`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    Code {subject.code} · {subject.theoryMarks}+{subject.practicalMarks} Marks
                  </div>
                  <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-50 truncate">
                    {subject.name}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                    {stats.masteredChapters}/{stats.totalChapters} mastered ·{" "}
                    {stats.inProgressChapters} active ·{" "}
                    {subjectSummaryMap.get(subject.id)?.demonstratedMasteryPercent !== null &&
                    subjectSummaryMap.get(subject.id)?.demonstratedMasteryPercent !== undefined
                      ? `${subjectSummaryMap.get(subject.id)?.demonstratedMasteryPercent}% mastery`
                      : "No mastery data"}
                  </div>

                  {/* Animated subject accent progress bar */}
                  <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${theme.barGradientClass} transition-[width] duration-500 ease-out`}
                      style={{ width: `${stats.percent}%` }}
                    />
                  </div>

                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-medium pt-0.5 ${theme.textClass}`}
                  >
                    <span>Manage syllabus</span>
                    <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </div>
                </div>

                <ArcGauge
                  percent={stats.percent}
                  size={94}
                  strokeWidth={8}
                  accentHex={theme.accentHex}
                  secondaryHex={theme.secondaryHex}
                  showTicks
                />
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Priority Subject Diagnostics + Weak Chapter Analysis + Achievements + XP Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          {/* Weak Chapter Analysis Summary (Module 6) */}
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
                  Lowest readiness subjects based on your current chapter completion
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
                          <span className={`text-xs font-semibold ${theme.textClass}`}>
                            {subject.name}
                          </span>
                          <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {stats.percent}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {remaining} {remaining === 1 ? "chapter" : "chapters"} pending mastery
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

        {/* Right Column: Achievements + Auditable XP History */}
        <div className="lg:col-span-5 space-y-6">
          {/* Achievement Medallions */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Command Honours
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Milestones unlocked from your real study records
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
                {unlockedCount}/{achievements.length}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {achievements.map((badge) => (
                <div
                  key={badge.id}
                  className={`p-3 rounded-xl border transition-colors flex items-start gap-3 ${
                    badge.unlocked
                      ? "bg-amber-500/8 dark:bg-amber-400/10 border-amber-500/35 dark:border-amber-400/35"
                      : "bg-slate-50/80 dark:bg-[#080D1B]/70 border-slate-200/80 dark:border-slate-800/80 opacity-80"
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                      badge.unlocked
                        ? "bg-amber-500/15 border-amber-400/50 text-amber-600 dark:text-amber-400"
                        : "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400"
                    }`}
                  >
                    {badge.unlocked ? (
                      <Award className="w-4 h-4" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {badge.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {badge.criteria}
                    </div>
                    <div
                      className={`font-mono tabular-nums text-[10px] font-medium mt-1 ${
                        badge.unlocked
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {badge.progressLabel}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Auditable XP Ledger */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Auditable XP History
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Unique reward transactions stored in IndexedDB
                </p>
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                {xpTransactions.length} entries
              </span>
            </div>

            {recentLedger.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <BookOpen className="w-5 h-5 mx-auto mb-2 text-slate-400" />
                No XP transactions yet. Complete a task, mission, revision, or focus session to earn XP.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {recentLedger.map((item) => (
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
                    <span
                      className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap shrink-0 ${
                        item.xp < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-amber-700 dark:text-amber-400"
                      }`}
                    >
                      {item.xp < 0 ? `${item.xp} XP` : `+${item.xp} XP`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Local Database Backup & Restore */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Local Study Database & Backup
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Stored offline in IndexedDB (Dexie schema v{progress.schemaVersion}) ·{" "}
                <span className="font-mono tabular-nums">
                  {chapters.length} chapters · {tasks.length} tasks · {revisions.length} revisions · {sessions.length} sessions
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Backup</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>

            <button
              type="button"
              disabled={isResetting}
              onClick={() => {
                setResetModalError(null);
                setConfirmReset(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset DB</span>
            </button>
          </div>
        </div>

        {backupFeedback ? (
          <div
            className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
              backupFeedback.type === "success"
                ? "bg-sky-50 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-200"
                : "bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200"
            }`}
          >
            {backupFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{backupFeedback.message}</span>
          </div>
        ) : null}
      </section>

      {/* Reset Database Confirmation Modal (portaled to body so it always centers in viewport) */}
      {confirmReset && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-db-title"
              className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/70 backdrop-blur-xs"
              onClick={() => {
                if (!isResetting) {
                  setResetModalError(null);
                  setConfirmReset(false);
                }
              }}
            >
              <div
                className="animate-modal-enter w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 p-6 space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4
                  id="reset-db-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
                >
                  Complete Application Reset
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  This permanently clears all personal data and returns Study Arc to its clean first-launch state: XP, XP ledger, study sessions, streaks, planner tasks, revisions, assessments, attempts, mistakes, bookmarks, availability profiles, commitments, daily overrides, generated schedules, progression history, curriculum sync history, custom chapters/questions, and saved preferences.
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                  Verified official CBSE curriculum chapters and source metadata are preserved cleanly with all progress and notes reset to zero. Export a JSON backup first if you want to keep your records.
                </p>
              </div>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => {
                  setResetModalError(null);
                  setConfirmReset(false);
                }}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetModalError ? (
              <div
                role="alert"
                className="p-3 rounded-xl border bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 flex items-start gap-2 text-xs"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>Reset failed: {resetModalError}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Backup First</span>
              </button>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => {
                    setResetModalError(null);
                    setConfirmReset(false);
                  }}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={handleResetDatabase}
                  className="px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-500 text-white active:scale-[0.98] transition-all whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isResetting ? "Resetting..." : "Confirm Reset"}
                </button>
              </div>
            </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
};
