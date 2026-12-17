import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Compass,
  Database,
  Download,
  Flame,
  Lock,
  Play,
  RotateCcw,
  ShieldCheck,
  Target,
  Trophy,
  Upload,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  ProgressRecord,
  StudySessionLog,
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
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import {
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  validateBackupPayload,
} from "../db/studyArcDb";
import { ArcGauge } from "./ArcGauge";
import { RankEmblem } from "./RankEmblem";

interface OverviewViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  progress: ProgressRecord;
  preferences: UserPreferences;
  onSelectSubject: (subjectId: SubjectId) => void;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onUpdateExamDate: (date: string) => void;
  onUpdateDailyGoal: (minutes: number) => void;
  onPreferencesRestored: (prefs: UserPreferences) => void;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  subjects,
  chapters,
  sessions,
  progress,
  preferences,
  onSelectSubject,
  onStartFocusOnChapter,
  onUpdateExamDate,
  onUpdateDailyGoal,
  onPreferencesRestored,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (!confirmReset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmReset(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmReset]);

  const readiness = getOverallReadinessFromChapters(subjects, chapters);
  const rank = getRankForXp(progress.xp);
  const nextRank = rank.nextXp !== null ? getRankForXp(rank.nextXp) : null;
  const daysLeft = getDaysUntilBoardExam(preferences.boardExamDate);

  const todayIso = getTodayIso();
  const todayMinutes = useMemo(
    () =>
      sessions
        .filter((s) => toLocalIsoDate(s.completedAt) === todayIso)
        .reduce((sum, s) => sum + s.minutes, 0),
    [sessions, todayIso]
  );

  const totalFocusMinutes = useMemo(
    () => sessions.reduce((sum, s) => sum + s.minutes, 0),
    [sessions]
  );

  const dailyGoalPct = Math.min(
    100,
    Math.round((todayMinutes / Math.max(1, preferences.dailyGoalMinutes)) * 100)
  );

  // Build real 7-day focus minutes series from IndexedDB sessions
  const weeklyActivity = useMemo(() => {
    const dayTotals = new Map<string, number>();
    for (const s of sessions) {
      const iso = toLocalIsoDate(s.completedAt);
      if (iso) {
        dayTotals.set(iso, (dayTotals.get(iso) ?? 0) + s.minutes);
      }
    }

    const days: Array<{
      iso: string;
      shortLabel: string;
      minutes: number;
      isToday: boolean;
    }> = [];
    const now = new Date();
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const iso = toLocalIsoDate(d);
      const shortLabel = d.toLocaleDateString(undefined, { weekday: "narrow" });
      days.push({
        iso,
        shortLabel,
        minutes: dayTotals.get(iso) ?? 0,
        isToday: iso === todayIso,
      });
    }
    return days;
  }, [sessions, todayIso]);

  const maxWeeklyMinutes = Math.max(
    preferences.dailyGoalMinutes,
    ...weeklyActivity.map((d) => d.minutes),
    30
  );

  const streakActiveToday =
    progress.lastStudyDate === todayIso || todayMinutes > 0;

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

  const totalMasteredChapters = useMemo(
    () =>
      chapters.filter(
        (ch) => ch.status === "Mastered" || ch.progressPercent >= 100
      ).length,
    [chapters]
  );

  const achievements = useMemo(
    () =>
      getAchievements({
        xp: progress.xp,
        streakDays: progress.streakDays,
        totalFocusMinutes,
        masteredChapters: totalMasteredChapters,
        readinessPercent: readiness,
      }),
    [
      progress.xp,
      progress.streakDays,
      totalFocusMinutes,
      totalMasteredChapters,
      readiness,
    ]
  );

  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  // Priority study queue from non-mastered chapters in IndexedDB
  const revisionQueue = useMemo(
    () =>
      [...chapters]
        .filter((ch) => ch.status !== "Mastered" && ch.progressPercent < 100)
        .sort((a, b) => {
          if (a.progressPercent !== b.progressPercent) {
            return a.progressPercent - b.progressPercent;
          }
          return b.marksWeight - a.marksWeight;
        })
        .slice(0, 5),
    [chapters]
  );

  const xpToNext =
    rank.nextXp === null ? 0 : Math.max(0, rank.nextXp - progress.xp);
  const rankProgressPct =
    rank.nextXp === null
      ? 100
      : Math.min(
          100,
          Math.round(
            ((progress.xp - rank.minXp) / (rank.nextXp - rank.minXp)) * 100
          )
        );

  const placeholderCount = chapters.filter((c) => c.isPlaceholder).length;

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
        message: `Exported ${backup.data.chapters.length} chapters, ${backup.data.missions.length} missions, and ${backup.data.studySessions.length} sessions.`,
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
        message: `Restored ${validation.backup.data.chapters.length} chapters and ${validation.backup.data.progress.xp} XP from backup.`,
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
    try {
      await resetDatabaseToCleanPlaceholders();
      setConfirmReset(false);
      setBackupFeedback({
        type: "success",
        message:
          "Reset local study database to clean CBSE 2026–27 placeholder chapters (0 XP).",
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Failed to reset database.",
      });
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
            {/* Left: Greeting + Rank & Animated XP Progression */}
            <div className="lg:col-span-7 space-y-5">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
                  {ACADEMIC_YEAR} Academic Command Centre · Offline IndexedDB
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
                  {getTimeGreeting()}, {rank.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
                  Track your six Class 12 subjects, complete chapter study missions, and build consistent focus momentum.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-1">
                <div className="flex items-center gap-3.5 shrink-0">
                  <RankEmblem level={rank.level} size={48} />
                  <div>
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Tier {rank.level} · {rank.subtitle}
                    </div>
                    <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {rank.title} Rank
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-0 sm:pl-4 sm:border-l border-slate-200 dark:border-slate-800/90 space-y-2">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      {progress.xp} XP
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {nextRank
                        ? `${xpToNext} XP to ${nextRank.title}`
                        : "Maximum Rank Reached"}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-900/90 rounded-full overflow-hidden border border-slate-200/70 dark:border-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 via-violet-500 to-amber-400 transition-[width] duration-500 ease-out"
                      style={{ width: `${rankProgressPct}%` }}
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
                    {totalMasteredChapters} / {chapters.length}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Total Deep Work
                  </div>
                  <div className="font-mono tabular-nums text-lg font-semibold text-sky-700 dark:text-sky-400">
                    {totalFocusMinutes} mins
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

            {/* Daily Focus Goal + 7-Day Activity Bars */}
            <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Daily Focus Goal</span>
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
              {/* 7-day real focus bar chart */}
              <div className="pt-1">
                <div className="flex items-end justify-between gap-1.5 h-9">
                  {weeklyActivity.map((day) => {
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
                <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                  <span>{dailyGoalPct}% today</span>
                  <span>Last 7 days</span>
                </div>
              </div>
            </div>

            {/* Study Streak Matrix */}
            <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Study Streak</span>
                <Flame className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
                  {progress.streakDays} {progress.streakDays === 1 ? "day" : "days"}
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    streakActiveToday
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {streakActiveToday ? "Secured today" : "Log a block today"}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1.5 pt-1">
                {weeklyActivity.map((day) => {
                  const active =
                    day.minutes > 0 ||
                    (day.isToday && progress.lastStudyDate === todayIso);
                  return (
                    <div
                      key={day.iso}
                      title={`${day.iso}: ${day.minutes} mins`}
                      className="flex flex-col items-center gap-1"
                    >
                      <div
                        className={`w-full h-3 rounded-sm border transition-colors ${
                          active
                            ? "bg-amber-500/85 dark:bg-amber-400/85 border-amber-400/60"
                            : day.isToday
                              ? "bg-slate-200/80 dark:bg-slate-800/90 border-sky-500/50"
                              : "bg-slate-200/60 dark:bg-slate-800/70 border-transparent"
                        }`}
                      />
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        {day.shortLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Subject Mastery Arcs */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Subject Mastery Arcs
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {ACADEMIC_YEAR} · Live IndexedDB mastery across all six subjects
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
                    {stats.inProgressChapters} active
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

      {/* Priority Weak-Subject Diagnostic + Active Queue + Recent XP Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6">
          {/* Weak-Subject Overview */}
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

          {/* Active Study Queue */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Active Study Queue
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Chapters with pending progress in your local database
                </p>
              </div>
              <Target className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            </div>

            {revisionQueue.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                All chapters in your database are Mastered (100%). Add new chapters in Syllabus Manager or run a Focus Timer block.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {revisionQueue.map((chapter) => {
                  const subj = getSubjectById(chapter.subjectId, subjects);
                  const theme = getSubjectVisualTheme(chapter.subjectId);
                  return (
                    <div
                      key={chapter.id}
                      className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className={`font-semibold ${theme.textClass}`}>
                            {subj.shortName}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{chapter.status}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {chapter.progressPercent}% done
                          </span>
                        </div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {chapter.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onStartFocusOnChapter(chapter)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                        >
                          <Play className="w-3 h-3" />
                          <span>Focus</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectSubject(chapter.subjectId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
                        >
                          <span>Edit Chapter</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Achievements + Recent XP Ledger */}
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

          {/* Recent XP Ledger */}
          <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Recent XP Ledger
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Completed missions and focus sessions stored in IndexedDB
              </p>
            </div>

            {progress.activities.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                <BookOpen className="w-5 h-5 mx-auto mb-2 text-slate-400" />
                No XP logged yet. Complete a chapter mission or focus session to begin.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {progress.activities.slice(0, 6).map((item) => (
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
                    <span className="font-mono tabular-nums text-xs font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                      +{item.xp} XP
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
                  {chapters.length} chapters · {sessions.length} sessions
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
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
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

      {/* Reset Database Confirmation Modal */}
      {confirmReset ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-db-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setConfirmReset(false)}
        >
          <div
            className="animate-modal-enter w-full max-w-md rounded-2xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h4
                  id="reset-db-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
                >
                  Reset Local Study Database
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  This clears all custom chapters, missions, study sessions, and XP, restoring clean CBSE 2026–27 placeholder slots. Export a JSON backup first if you want to keep your records.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                aria-label="Close confirmation dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleResetDatabase}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-500 text-white active:scale-[0.98] transition-all whitespace-nowrap"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
