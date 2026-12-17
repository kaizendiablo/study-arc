import React, { useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  Flame,
  Play,
  RotateCcw,
  Trophy,
  Upload,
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
  getDaysUntilBoardExam,
  getOverallReadinessFromChapters,
  getRankForXp,
  getSubjectProgressStats,
  getTodayIso,
  toLocalIsoDate,
} from "../utils/gamification";
import {
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  validateBackupPayload,
} from "../db/studyArcDb";
import { ArcGauge } from "./ArcGauge";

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

  const readiness = getOverallReadinessFromChapters(subjects, chapters);
  const rank = getRankForXp(progress.xp);
  const daysLeft = getDaysUntilBoardExam(preferences.boardExamDate);

  const todayIso = getTodayIso();
  const todayMinutes = sessions
    .filter((s) => toLocalIsoDate(s.completedAt) === todayIso)
    .reduce((sum, s) => sum + s.minutes, 0);
  const dailyGoalPct = Math.min(
    100,
    Math.round((todayMinutes / Math.max(1, preferences.dailyGoalMinutes)) * 100)
  );

  // Build priority study queue from non-mastered chapters in IndexedDB
  const revisionQueue = [...chapters]
    .filter((ch) => ch.status !== "Mastered" && ch.progressPercent < 100)
    .sort((a, b) => {
      if (a.progressPercent !== b.progressPercent) {
        return a.progressPercent - b.progressPercent;
      }
      return b.marksWeight - a.marksWeight;
    })
    .slice(0, 5);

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
                {ACADEMIC_YEAR} · IndexedDB Readiness
              </p>
              <h2 className="text-2xl font-semibold text-slate-900 dark:text-slate-100 mt-1 text-balance">
                {rank.title} Tier
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {progress.xp} XP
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
                  value={preferences.boardExamDate}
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
                {todayMinutes} / {preferences.dailyGoalMinutes}m
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono tabular-nums">{dailyGoalPct}% today</span>
                <select
                  aria-label="Daily focus goal minutes"
                  value={preferences.dailyGoalMinutes}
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
                {progress.streakDays} {progress.streakDays === 1 ? "day" : "days"}
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Complete a chapter mission or focus block daily
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Subject Mastery Arcs */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Subject Mastery Arcs
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {ACADEMIC_YEAR} · Calculated automatically from your IndexedDB chapters ({placeholderCount} placeholder{" "}
              {placeholderCount === 1 ? "slot" : "slots"} pending verified syllabus)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {subjects.map((subject) => {
            const stats = getSubjectProgressStats(subject.id, chapters);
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
                    {stats.masteredChapters}/{stats.totalChapters} mastered ·{" "}
                    {stats.inProgressChapters} active
                  </div>
                  <div className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 pt-1">
                    <span>Manage syllabus</span>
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
                Active Study Queue
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Chapters with pending progress in your local database
              </p>
            </div>
          </div>

          {revisionQueue.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              All chapters in your database are Mastered (100%). Add new chapters in Syllabus Manager or run a Focus Timer block.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {revisionQueue.map((chapter) => {
                const subj = getSubjectById(chapter.subjectId, subjects);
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        <span>Focus</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectSubject(chapter.subjectId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0"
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

        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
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
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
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
                  <span className="font-mono tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap shrink-0">
                    +{item.xp} XP
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Local Database Backup & Restore */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-teal-700 dark:text-teal-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset DB</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleResetDatabase}
                  className="px-3 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white whitespace-nowrap"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2.5 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        {backupFeedback ? (
          <div
            className={`p-3 rounded-lg border flex items-start gap-2.5 text-xs ${
              backupFeedback.type === "success"
                ? "bg-teal-50 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-200"
                : "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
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
    </div>
  );
};
