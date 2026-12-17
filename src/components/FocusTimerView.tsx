import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Coffee,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  FocusMode,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
} from "../types";
import { getTodayIso, toLocalIsoDate } from "../utils/gamification";
import { getWeeklyFocusMinutes } from "../utils/streakEngine";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { calculateFocusSessionXp } from "../utils/xpEngine";
import { ArcGauge } from "./ArcGauge";

export interface FocusLaunchPlan {
  key: number;
  chapter: ChapterRecord | null;
  minutes?: number;
  mode?: Exclude<FocusMode, "short_break" | "long_break">;
  taskTitle?: string;
}

interface FocusTimerViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  initialChapter: ChapterRecord | null;
  launchPlan?: FocusLaunchPlan | null;
  sessions: StudySessionLog[];
  onLogSession: (payload: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    minutes: number;
    plannedMinutes: number;
    mode: Exclude<FocusMode, "short_break" | "long_break">;
    notes: string;
    sessionKey: string;
  }) => Promise<unknown> | void;
}

interface ModeOption {
  id: FocusMode;
  label: string;
  defaultMinutes: number;
  isBreak: boolean;
}

const MODE_OPTIONS: ModeOption[] = [
  { id: "pomodoro", label: "25m Pomodoro", defaultMinutes: 25, isBreak: false },
  { id: "deep", label: "50m Deep Focus", defaultMinutes: 50, isBreak: false },
  { id: "custom", label: "Custom Focus", defaultMinutes: 35, isBreak: false },
  { id: "short_break", label: "5m Short Break", defaultMinutes: 5, isBreak: true },
  { id: "long_break", label: "15m Long Break", defaultMinutes: 15, isBreak: true },
];

export const FocusTimerView: React.FC<FocusTimerViewProps> = ({
  subjects,
  chapters,
  initialChapter,
  launchPlan,
  sessions,
  onLogSession,
}) => {
  const fallbackChapter = launchPlan?.chapter ?? initialChapter ?? chapters[0];
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>(
    fallbackChapter?.subjectId ?? "physics"
  );
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    fallbackChapter?.id ?? ""
  );
  const [mode, setMode] = useState<FocusMode>(launchPlan?.mode ?? "pomodoro");
  const [customMinutes, setCustomMinutes] = useState<number>(35);
  const [plannedMinutes, setPlannedMinutes] = useState<number>(
    launchPlan?.minutes ?? 25
  );
  const [secondsLeft, setSecondsLeft] = useState<number>(
    (launchPlan?.minutes ?? 25) * 60
  );
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [hasStarted, setHasStarted] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>(launchPlan?.taskTitle ?? "");
  const [completionBanner, setCompletionBanner] = useState<{
    type: "study" | "break" | "info";
    text: string;
  } | null>(null);

  const notesRef = useRef<string>(notes);
  const activeRunKeyRef = useRef<string | null>(null);
  const completedKeysRef = useRef<Set<string>>(new Set());
  const endTimeMsRef = useRef<number | null>(null);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    if (launchPlan) {
      if (launchPlan.chapter) {
        setSelectedSubject(launchPlan.chapter.subjectId);
        setSelectedChapterId(launchPlan.chapter.id);
      }
      const mins = Math.max(5, Math.min(180, launchPlan.minutes ?? 25));
      const resolvedMode: FocusMode =
        launchPlan.mode ??
        (mins === 25 ? "pomodoro" : mins === 50 ? "deep" : "custom");
      setIsRunning(false);
      setHasStarted(false);
      endTimeMsRef.current = null;
      activeRunKeyRef.current = null;
      setMode(resolvedMode);
      if (resolvedMode === "custom") {
        setCustomMinutes(mins);
      }
      setPlannedMinutes(mins);
      setSecondsLeft(mins * 60);
      if (launchPlan.taskTitle) {
        setNotes(launchPlan.taskTitle);
      }
      setCompletionBanner(null);
      return;
    }

    if (initialChapter && !isRunning && !hasStarted) {
      setSelectedSubject(initialChapter.subjectId);
      setSelectedChapterId(initialChapter.id);
    }
  }, [launchPlan, initialChapter]);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === selectedSubject),
    [chapters, selectedSubject]
  );

  const activeChapter = useMemo(
    () =>
      subjectChapters.find((c) => c.id === selectedChapterId) ??
      subjectChapters[0] ??
      chapters[0],
    [subjectChapters, selectedChapterId, chapters]
  );

  const isBreakMode = mode === "short_break" || mode === "long_break";
  const totalSeconds = Math.max(60, plannedMinutes * 60);
  const elapsedSeconds = Math.max(0, totalSeconds - secondsLeft);
  const elapsedWholeMinutes = Math.floor(elapsedSeconds / 60);

  const previewXp = isBreakMode
    ? 0
    : calculateFocusSessionXp({ minutes: plannedMinutes, mode });

  // Today & Weekly live metrics from IndexedDB sessions
  const todayIso = getTodayIso();
  const todayFocusMinutes = useMemo(
    () =>
      sessions
        .filter((s) => toLocalIsoDate(s.completedAt) === todayIso)
        .reduce((sum, s) => sum + s.minutes, 0),
    [sessions, todayIso]
  );
  const weeklyFocus = useMemo(
    () => getWeeklyFocusMinutes(sessions, todayIso),
    [sessions, todayIso]
  );
  const totalFocusMinutes = useMemo(
    () => sessions.reduce((sum, s) => sum + s.minutes, 0),
    [sessions]
  );

  const finalizeRun = useCallback(
    (actualMinutesToLog: number) => {
      const runKey =
        activeRunKeyRef.current ??
        `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      if (completedKeysRef.current.has(runKey)) return;
      completedKeysRef.current.add(runKey);

      setIsRunning(false);
      setHasStarted(false);
      endTimeMsRef.current = null;
      activeRunKeyRef.current = null;
      setSecondsLeft(plannedMinutes * 60);

      if (isBreakMode) {
        setCompletionBanner({
          type: "break",
          text: `${
            mode === "short_break" ? "Short break" : "Long break"
          } finished. Breaks are never logged as study time or XP.`,
        });
        return;
      }

      if (!activeChapter || actualMinutesToLog < 1) {
        setCompletionBanner({
          type: "info",
          text: "Focus block under 1 minute cannot be logged or rewarded.",
        });
        return;
      }

      const studyMode = mode as Exclude<FocusMode, "short_break" | "long_break">;
      const earnedXp = calculateFocusSessionXp({
        minutes: actualMinutesToLog,
        mode: studyMode,
      });
      const sessionNotes =
        notesRef.current.trim() || "Completed timed focus session.";

      void onLogSession({
        subjectId: activeChapter.subjectId,
        chapterId: activeChapter.id,
        chapterTitle: activeChapter.title,
        minutes: actualMinutesToLog,
        plannedMinutes,
        mode: studyMode,
        notes: sessionNotes,
        sessionKey: runKey,
      });

      setCompletionBanner({
        type: "study",
        text: `Logged ${actualMinutesToLog}m focus session on "${activeChapter.title}" (+${earnedXp} XP).`,
      });
      setNotes("");
    },
    [activeChapter, isBreakMode, mode, onLogSession, plannedMinutes]
  );

  // Wall-clock accurate countdown ticker while running
  useEffect(() => {
    if (!isRunning) return;
    endTimeMsRef.current = Date.now() + secondsLeft * 1000;

    const timer = window.setInterval(() => {
      if (endTimeMsRef.current === null) return;
      const remaining = Math.max(
        0,
        Math.ceil((endTimeMsRef.current - Date.now()) / 1000)
      );
      setSecondsLeft(remaining);
    }, 500);

    return () => window.clearInterval(timer);
  }, [isRunning]);

  // Trigger automatic completion strictly once when timer naturally hits 00:00
  useEffect(() => {
    if (!isRunning || secondsLeft !== 0) return;
    finalizeRun(plannedMinutes);
  }, [isRunning, secondsLeft, plannedMinutes, finalizeRun]);

  const handleSelectMode = (opt: ModeOption) => {
    const mins = opt.id === "custom" ? customMinutes : opt.defaultMinutes;
    setIsRunning(false);
    setHasStarted(false);
    endTimeMsRef.current = null;
    activeRunKeyRef.current = null;
    setMode(opt.id);
    setPlannedMinutes(mins);
    setSecondsLeft(mins * 60);
    setCompletionBanner(null);
  };

  const handleCustomMinutesChange = (rawVal: number) => {
    const clamped = Math.max(1, Math.min(180, Math.round(rawVal || 25)));
    setCustomMinutes(clamped);
    if (mode === "custom" && !isRunning && !hasStarted) {
      setPlannedMinutes(clamped);
      setSecondsLeft(clamped * 60);
    }
  };

  const handleSubjectChange = (subjId: SubjectId) => {
    if (isRunning || hasStarted) return;
    setSelectedSubject(subjId);
    const first = chapters.find((c) => c.subjectId === subjId);
    if (first) setSelectedChapterId(first.id);
  };

  const handleStartOrToggle = () => {
    if (!isBreakMode && !activeChapter) return;
    setCompletionBanner(null);

    if (isRunning) {
      setIsRunning(false);
      endTimeMsRef.current = null;
      return;
    }

    if (!activeRunKeyRef.current) {
      activeRunKeyRef.current = `sess-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 7)}`;
    }
    setHasStarted(true);
    setIsRunning(true);
  };

  const handleReset = () => {
    setIsRunning(false);
    setHasStarted(false);
    endTimeMsRef.current = null;
    activeRunKeyRef.current = null;
    setSecondsLeft(plannedMinutes * 60);
    setCompletionBanner(null);
  };

  const handleCompleteEarly = () => {
    if (isBreakMode || !activeChapter || elapsedWholeMinutes < 1) return;
    finalizeRun(elapsedWholeMinutes);
  };

  const elapsedPct = Math.min(
    100,
    Math.round((elapsedSeconds / totalSeconds) * 100)
  );
  const minsStr = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secsStr = String(secondsLeft % 60).padStart(2, "0");

  const activeSubjectDef = getSubjectById(
    activeChapter?.subjectId ?? selectedSubject,
    subjects
  );
  const activeTheme = getSubjectVisualTheme(activeSubjectDef.id);
  const statusLabel = isRunning
    ? isBreakMode
      ? "Break Active"
      : "In Focus"
    : hasStarted
      ? "Paused"
      : isBreakMode
        ? "Break Ready"
        : "Ready";

  return (
    <div className="space-y-6">
      {/* Daily & Weekly Focus Telemetry Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Today&apos;s Focus Time
            </div>
            <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50 mt-0.5">
              {todayFocusMinutes}m
            </div>
          </div>
          <Timer className="w-5 h-5 text-sky-500 dark:text-sky-400 shrink-0" />
        </div>

        <div className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Weekly Focus ({weeklyFocus.weekStartIso})
            </div>
            <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50 mt-0.5">
              {weeklyFocus.totalMinutes}m
            </div>
          </div>
          <Flame className="w-5 h-5 text-violet-500 dark:text-violet-400 shrink-0" />
        </div>

        <div className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4 flex items-center justify-between">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Total Verified Focus
            </div>
            <div className="font-mono tabular-nums text-2xl font-bold text-amber-700 dark:text-amber-400 mt-0.5">
              {totalFocusMinutes}m
            </div>
          </div>
          <CheckCircle2 className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Timer Stage */}
        <section className="lg:col-span-5 relative overflow-hidden bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
                Focus Command Timer
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isBreakMode
                  ? "Recovery interval · 0 XP (breaks never count as study time)"
                  : "Completed sessions award real XP and update streaks"}
              </p>
            </div>
            <span
              className={`font-mono tabular-nums text-xs font-semibold shrink-0 ${
                isBreakMode
                  ? "text-slate-500 dark:text-slate-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {isBreakMode ? "0 XP" : `+${previewXp} XP`}
            </span>
          </div>

          {/* Mode Selector (Study modes + Break modes) */}
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800/90 rounded-lg">
            {MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isRunning || hasStarted}
                onClick={() => handleSelectMode(opt)}
                className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-50 ${
                  mode === opt.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Custom minutes input when Custom Focus selected */}
          {mode === "custom" ? (
            <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800">
              <label
                htmlFor="custom-focus-mins"
                className="text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Custom Focus Duration (minutes)
              </label>
              <input
                id="custom-focus-mins"
                type="number"
                min={1}
                max={180}
                disabled={isRunning || hasStarted}
                value={customMinutes}
                onChange={(e) => handleCustomMinutesChange(Number(e.target.value))}
                className="w-20 px-2 py-1 text-right font-mono tabular-nums text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-60"
              />
            </div>
          ) : null}

          <div className="flex flex-col items-center py-2">
            <ArcGauge
              percent={elapsedPct}
              size={212}
              strokeWidth={12}
              accentHex={isBreakMode ? "#64748B" : activeTheme.accentHex}
              secondaryHex={isBreakMode ? "#475569" : activeTheme.secondaryHex}
              showTicks
              label={`${minsStr}:${secsStr}`}
              sublabel={statusLabel}
              valueClassName="font-mono tabular-nums font-bold text-3xl text-slate-900 dark:text-slate-50 leading-none"
            />
            {hasStarted && !isBreakMode ? (
              <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-2">
                Actual elapsed: {elapsedWholeMinutes}m {elapsedSeconds % 60}s
              </p>
            ) : null}
          </div>

          {!isBreakMode ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Subject
                </label>
                <select
                  disabled={isRunning || hasStarted}
                  value={selectedSubject}
                  onChange={(e) =>
                    handleSubjectChange(e.target.value as SubjectId)
                  }
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-60"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target Chapter
                </label>
                <select
                  disabled={isRunning || hasStarted}
                  value={activeChapter?.id ?? ""}
                  onChange={(e) => setSelectedChapterId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-60"
                >
                  {subjectChapters.length === 0 ? (
                    <option value="">No chapters in subject yet</option>
                  ) : (
                    subjectChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Session Goal or Revision Notes
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g., Derivations and NCERT exercise check"
                  className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-start gap-2.5">
              <Coffee className="w-4 h-4 text-sky-500 mt-0.5 shrink-0" />
              <span>
                Take a short break away from your desk. Break timers help pacing and never add study minutes or XP.
              </span>
            </div>
          )}

          {/* Start / Pause / Resume / Reset / Complete Early */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!isBreakMode && !activeChapter}
              onClick={handleStartOrToggle}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white active:scale-[0.98] transition-all whitespace-nowrap"
            >
              {isRunning ? (
                <>
                  <Pause className="w-4 h-4" />
                  <span>Pause</span>
                </>
              ) : hasStarted ? (
                <>
                  <Play className="w-4 h-4" />
                  <span>Resume</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4" />
                  <span>{isBreakMode ? "Start Break" : "Start Focus"}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleReset}
              aria-label="Reset timer"
              title="Reset without logging"
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {!isBreakMode ? (
              <button
                type="button"
                disabled={!activeChapter || elapsedWholeMinutes < 1}
                onClick={handleCompleteEarly}
                title={
                  elapsedWholeMinutes < 1
                    ? "Study for at least 1 full minute to record actual duration"
                    : `Finish now and record ${elapsedWholeMinutes}m actual focus`
                }
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>
                  {elapsedWholeMinutes >= 1
                    ? `Finish (${elapsedWholeMinutes}m)`
                    : "Min 1m to Log"}
                </span>
              </button>
            ) : null}
          </div>

          {completionBanner ? (
            <div
              className={`animate-panel-enter p-3 rounded-xl border text-xs ${
                completionBanner.type === "study"
                  ? "bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-200"
                  : "bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
              }`}
            >
              {completionBanner.text}
            </div>
          ) : null}
        </section>

        {/* Study Session Log Table */}
        <section className="lg:col-span-7 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Verified Focus Session Log
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Only completed focus sessions (≥ 1 full minute) appear here and count toward streaks & XP
              </p>
            </div>
            <span className="font-mono tabular-nums text-xs font-semibold text-sky-700 dark:text-sky-400 shrink-0">
              {sessions.length} {sessions.length === 1 ? "session" : "sessions"}
            </span>
          </div>

          {sessions.length === 0 ? (
            <div className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No completed focus sessions recorded yet. Start a 25m Pomodoro or 50m Deep Focus block to log real study time.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Subject & Chapter</th>
                    <th className="py-2.5 pr-4 font-medium">Notes</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Duration</th>
                    <th className="py-2.5 font-medium text-right">XP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
                  {sessions.map((session) => {
                    const subj = getSubjectById(session.subjectId, subjects);
                    const theme = getSubjectVisualTheme(session.subjectId);
                    const localDate = toLocalIsoDate(session.completedAt);
                    return (
                      <tr
                        key={session.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/35 transition-colors"
                      >
                        <td className="py-3 pr-4 align-top">
                          <div className="flex items-center gap-2">
                            <span className={`text-xs font-semibold ${theme.textClass}`}>
                              {subj.shortName}
                            </span>
                            {session.mode ? (
                              <span className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                                · {session.mode}
                              </span>
                            ) : null}
                          </div>
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                            {session.chapterTitle}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-0.5">
                            {localDate}
                          </div>
                          {session.chapterReferenceStatus === "unavailable" ||
                          session.chapterId === "unavailable" ? (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Unavailable chapter · Historical record
                            </div>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 align-top text-xs text-slate-600 dark:text-slate-400 max-w-xs">
                          {session.notes}
                        </td>
                        <td className="py-3 pr-4 align-top text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {session.minutes}m
                        </td>
                        <td className="py-3 align-top text-right font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400 whitespace-nowrap">
                          +{session.xpEarned}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
