import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Award,
  BookOpen,
  CalendarClock,
  Clock,
  LayoutDashboard,
  ListChecks,
  Menu,
  Moon,
  Play,
  Sun,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, SUBJECTS } from "./data/curriculum";
import type {
  ActiveTab,
  ChapterRecord,
  FocusMode,
  ProgressRecord,
  StudyTaskRecord,
  SubjectId,
  UserPreferences,
} from "./types";
import {
  db,
  initializeStudyDatabase,
  logStudySession,
} from "./db/studyArcDb";
import {
  getOverallReadinessFromChapters,
  getRankForXp,
  getSubjectProgressStats,
  loadPreferences,
  savePreferences,
} from "./utils/gamification";
import { calculateStudyStreak } from "./utils/streakEngine";
import { getSubjectVisualTheme } from "./utils/subjectTheme";
import { getPlayerLevelInfo } from "./utils/xpEngine";
import { OverviewView } from "./components/OverviewView";
import { PlannerView } from "./components/PlannerView";
import { SyllabusView } from "./components/SyllabusView";
import { RevisionsView } from "./components/RevisionsView";
import {
  FocusTimerView,
  type FocusLaunchPlan,
} from "./components/FocusTimerView";
import { RankEmblem } from "./components/RankEmblem";

const EMPTY_PROGRESS: ProgressRecord = {
  id: "main",
  xp: 0,
  streakDays: 0,
  longestStreakDays: 0,
  lastStudyDate: null,
  schemaVersion: 4,
  activities: [],
  updatedAt: "",
};

export function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    loadPreferences()
  );
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [syllabusSubject, setSyllabusSubject] = useState<SubjectId | "all">("all");
  const [targetChapter, setTargetChapter] = useState<ChapterRecord | null>(null);
  const [focusLaunchPlan, setFocusLaunchPlan] = useState<FocusLaunchPlan | null>(
    null
  );
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [rewardToast, setRewardToast] = useState<{
    id: number;
    title: string;
    detail: string;
    isLevelOrRankUp: boolean;
  } | null>(null);

  const baselineLoadedRef = useRef(false);
  const prevXpRef = useRef<number>(0);
  const prevLevelRef = useRef<number>(1);
  const prevRankLevelRef = useRef<number>(1);

  useEffect(() => {
    initializeStudyDatabase()
      .then(() => setDbReady(true))
      .catch((err) => {
        setDbError(
          err instanceof Error
            ? err.message
            : "Failed to open local IndexedDB database."
        );
      });
  }, []);

  useEffect(() => {
    savePreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    const root = document.documentElement;
    if (preferences.darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [preferences.darkMode]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileDrawerOpen]);

  const subjects =
    useLiveQuery(() => db.subjects.orderBy("order").toArray(), [], SUBJECTS) ??
    SUBJECTS;
  const chapters =
    useLiveQuery(() => db.chapters.toArray(), [], []) ?? [];
  const missions =
    useLiveQuery(() => db.missions.toArray(), [], []) ?? [];
  const sessions =
    useLiveQuery(
      () => db.studySessions.orderBy("completedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const tasks =
    useLiveQuery(() => db.studyTasks.toArray(), [], []) ?? [];
  const revisions =
    useLiveQuery(() => db.revisionItems.toArray(), [], []) ?? [];
  const xpTransactions =
    useLiveQuery(
      () => db.xpTransactions.orderBy("createdAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const practiceLogs =
    useLiveQuery(
      () => db.practiceLogs.orderBy("recordedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const progress =
    useLiveQuery(() => db.progress.get("main"), [], EMPTY_PROGRESS) ??
    EMPTY_PROGRESS;

  // Detect live XP gains, player level-ups, and rank-up transitions after initial hydration
  useEffect(() => {
    if (!dbReady || !progress.updatedAt) return;
    const currentRank = getRankForXp(progress.xp);
    const currentLevelInfo = getPlayerLevelInfo(progress.xp);

    if (!baselineLoadedRef.current) {
      baselineLoadedRef.current = true;
      prevXpRef.current = progress.xp;
      prevLevelRef.current = currentLevelInfo.level;
      prevRankLevelRef.current = currentRank.level;
      return;
    }

    const xpDelta = progress.xp - prevXpRef.current;
    const rankUp = currentRank.level > prevRankLevelRef.current;
    const levelUp = currentLevelInfo.level > prevLevelRef.current;

    if (xpDelta > 0 || rankUp || levelUp) {
      setRewardToast({
        id: Date.now(),
        title: rankUp
          ? `Rank Promoted · ${currentRank.title}`
          : levelUp
            ? `Level Up · Level ${currentLevelInfo.level}`
            : `+${xpDelta} XP Earned`,
        detail:
          rankUp || levelUp
            ? `Level ${currentLevelInfo.level} · ${progress.xp} total XP`
            : `Level ${currentLevelInfo.level} · ${progress.xp} XP`,
        isLevelOrRankUp: rankUp || levelUp,
      });
    } else if (xpDelta < 0) {
      setRewardToast({
        id: Date.now(),
        title: `${xpDelta} XP Reversed`,
        detail: `Level ${currentLevelInfo.level} · ${progress.xp} XP`,
        isLevelOrRankUp: false,
      });
    }

    prevXpRef.current = progress.xp;
    prevLevelRef.current = currentLevelInfo.level;
    prevRankLevelRef.current = currentRank.level;
  }, [dbReady, progress.xp, progress.updatedAt]);

  useEffect(() => {
    if (!rewardToast) return;
    const timer = window.setTimeout(() => setRewardToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [rewardToast]);

  const handleLogSession = useCallback(
    async (payload: {
      subjectId: SubjectId;
      chapterId: string;
      chapterTitle: string;
      minutes: number;
      plannedMinutes: number;
      mode: Exclude<FocusMode, "short_break" | "long_break">;
      notes: string;
      sessionKey: string;
    }) => {
      await logStudySession(payload, preferences);
    },
    [preferences]
  );

  const handleSelectSubject = (subjId: SubjectId) => {
    setSyllabusSubject(subjId);
    setActiveTab("syllabus");
    setMobileDrawerOpen(false);
  };

  const handleStartFocusOnChapter = (chapter: ChapterRecord) => {
    setFocusLaunchPlan(null);
    setTargetChapter(chapter);
    setActiveTab("focus");
    setMobileDrawerOpen(false);
  };

  const handleStartFocusFromTask = (task: StudyTaskRecord) => {
    const linked =
      chapters.find((c) => c.id === task.chapterId) ??
      chapters.find((c) => c.subjectId === task.subjectId) ??
      null;
    const mins = Math.max(5, Math.min(180, task.plannedMinutes));
    const mode: Exclude<FocusMode, "short_break" | "long_break"> =
      mins === 25 ? "pomodoro" : mins === 50 ? "deep" : "custom";

    setTargetChapter(linked);
    setFocusLaunchPlan({
      key: Date.now(),
      chapter: linked,
      minutes: mins,
      mode,
      taskTitle: task.title,
    });
    setActiveTab("focus");
    setMobileDrawerOpen(false);
  };

  const rank = getRankForXp(progress.xp);
  const levelInfo = getPlayerLevelInfo(progress.xp);
  const readiness = getOverallReadinessFromChapters(subjects, chapters);
  const streakResult = calculateStudyStreak({
    sessions,
    minDailyMinutes: preferences.streakMinMinutes ?? 25,
    previousLongestStreak: progress.longestStreakDays ?? progress.streakDays,
  });

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "planner", label: "Planner", icon: ListChecks },
    { id: "syllabus", label: "Syllabus", icon: BookOpen },
    { id: "revisions", label: "Revisions", icon: CalendarClock },
    { id: "focus", label: "Focus Timer", icon: Clock },
  ];

  const activeTabTitle =
    navItems.find((n) => n.id === activeTab)?.label ?? "Overview";

  const renderSidebarBody = (onNavigate?: () => void) => (
    <>
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800/80 shrink-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab("overview");
            onNavigate?.();
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 32 32"
            fill="none"
            aria-hidden="true"
            className="shrink-0"
          >
            <rect
              width="32"
              height="32"
              rx="8"
              className="fill-slate-900 dark:fill-[#080D1B]"
              stroke="#38BDF8"
              strokeOpacity="0.45"
              strokeWidth="1.2"
            />
            <path
              d="M7 22a9 9 0 0 1 18 0"
              stroke="#38BDF8"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <circle cx="16" cy="11.5" r="2" fill="#EAB308" />
          </svg>
          <span>Study Arc</span>
        </button>

        {onNavigate ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation drawer"
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        ) : null}
      </div>

      <nav className="p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                onNavigate?.();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-xl transition-all whitespace-nowrap ${
                active
                  ? "bg-sky-500/12 dark:bg-sky-400/12 text-sky-700 dark:text-sky-300 border border-sky-500/30 dark:border-sky-400/30"
                  : "text-slate-600 dark:text-slate-400 border border-transparent hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-4 pt-4 pb-3 border-t border-slate-200/80 dark:border-slate-800/80 mt-2 overflow-y-auto">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1 mb-2">
          {ACADEMIC_YEAR}
        </p>
        <div className="space-y-1">
          {subjects.map((subj) => {
            const stats = getSubjectProgressStats(subj.id, chapters);
            const theme = getSubjectVisualTheme(subj.id);
            const isActiveSubject =
              activeTab === "syllabus" && syllabusSubject === subj.id;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => handleSelectSubject(subj.id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs rounded-lg transition-colors ${
                  isActiveSubject
                    ? "bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-slate-50 font-semibold"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/50"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-3.5 rounded-full shrink-0 ${theme.indicatorBgClass}`}
                  />
                  <span className="truncate">{subj.shortName}</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {stats.percent}%
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-auto p-4 border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <RankEmblem level={rank.level} size={36} />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              Lv.{levelInfo.level} · {rank.title}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {progress.xp} XP · {readiness}% Arc
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setPreferences((prev) => ({ ...prev, darkMode: !prev.darkMode }))
          }
          aria-label={
            preferences.darkMode ? "Switch to light mode" : "Switch to dark mode"
          }
          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/90 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          {preferences.darkMode ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F7FC] dark:bg-[#060913] hud-canvas-backdrop text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:w-[256px] lg:flex-col lg:shrink-0 border-r border-slate-200/85 dark:border-slate-800/85 bg-white/95 dark:bg-[#0A1020]/90 backdrop-blur-md">
        {renderSidebarBody()}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      {mobileDrawerOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] h-full flex flex-col bg-white dark:bg-[#0A1020] border-r border-slate-200 dark:border-slate-800 shadow-2xl">
            {renderSidebarBody(() => setMobileDrawerOpen(false))}
          </aside>
        </div>
      ) : null}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200/85 dark:border-slate-800/85 bg-white/90 dark:bg-[#0A1020]/85 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="lg:hidden font-display text-base font-bold text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0">
              Study Arc
            </span>
            <span className="lg:hidden text-slate-300 dark:text-slate-700">/</span>
            <span className="text-sm font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap truncate">
              {ACADEMIC_YEAR} <span aria-hidden="true">·</span> {activeTabTitle}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
              <span className="text-sky-700 dark:text-sky-400 font-semibold">
                Lv.{levelInfo.level}
              </span>{" "}
              ·{" "}
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                {progress.xp} XP
              </span>{" "}
              · {streakResult.currentStreak}d streak
            </span>
            <button
              type="button"
              onClick={() =>
                setPreferences((prev) => ({ ...prev, darkMode: !prev.darkMode }))
              }
              aria-label="Toggle theme"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {preferences.darkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("focus")}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Focus</span>
            </button>
          </div>
        </header>

        {/* Compact Mobile Tab Strip */}
        <div className="lg:hidden flex items-center gap-1 px-4 py-2 border-b border-slate-200/85 dark:border-slate-800/85 bg-white/90 dark:bg-[#0A1020]/85 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {dbError ? (
            <div className="bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-800 rounded-2xl p-6 text-sm text-rose-800 dark:text-rose-200">
              Local database error: {dbError}
            </div>
          ) : !dbReady ? (
            <div className="space-y-6" aria-busy="true" aria-label="Loading local study database">
              <div className="h-56 rounded-2xl bg-slate-200/60 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80" />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-36 rounded-2xl bg-slate-200/50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800/80"
                  />
                ))}
              </div>
            </div>
          ) : (
            <div key={activeTab} className="animate-panel-enter">
              {activeTab === "overview" ? (
                <OverviewView
                  subjects={subjects}
                  chapters={chapters}
                  sessions={sessions}
                  tasks={tasks}
                  revisions={revisions}
                  xpTransactions={xpTransactions}
                  practiceLogs={practiceLogs}
                  progress={progress}
                  preferences={preferences}
                  onSelectSubject={handleSelectSubject}
                  onNavigateTab={setActiveTab}
                  onStartFocusOnChapter={handleStartFocusOnChapter}
                  onStartFocusFromTask={handleStartFocusFromTask}
                  onUpdateExamDate={(boardExamDate) =>
                    setPreferences((prev) => ({ ...prev, boardExamDate }))
                  }
                  onUpdateDailyGoal={(dailyGoalMinutes) =>
                    setPreferences((prev) => ({ ...prev, dailyGoalMinutes }))
                  }
                  onUpdateStreakMinMinutes={(streakMinMinutes) =>
                    setPreferences((prev) => ({ ...prev, streakMinMinutes }))
                  }
                  onPreferencesRestored={(restored) => setPreferences(restored)}
                />
              ) : null}

              {activeTab === "planner" ? (
                <PlannerView
                  subjects={subjects}
                  chapters={chapters}
                  tasks={tasks}
                  onStartFocusFromTask={handleStartFocusFromTask}
                />
              ) : null}

              {activeTab === "syllabus" ? (
                <SyllabusView
                  subjects={subjects}
                  chapters={chapters}
                  missions={missions}
                  sessions={sessions}
                  revisions={revisions}
                  practiceLogs={practiceLogs}
                  selectedSubject={syllabusSubject}
                  onSelectSubject={setSyllabusSubject}
                  onStartFocusOnChapter={handleStartFocusOnChapter}
                />
              ) : null}

              {activeTab === "revisions" ? (
                <RevisionsView
                  subjects={subjects}
                  chapters={chapters}
                  revisions={revisions}
                />
              ) : null}

              {activeTab === "focus" ? (
                <FocusTimerView
                  subjects={subjects}
                  chapters={chapters}
                  initialChapter={targetChapter}
                  launchPlan={focusLaunchPlan}
                  sessions={sessions}
                  onLogSession={handleLogSession}
                />
              ) : null}
            </div>
          )}
        </main>
      </div>

      {/* Subtle XP Gain / Level-Up / Rank-Up HUD Toast */}
      {rewardToast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 animate-toast-enter max-w-xs rounded-xl border bg-white/95 dark:bg-[#0D1426]/95 backdrop-blur-md shadow-xl p-3.5 flex items-center gap-3 ${
            rewardToast.isLevelOrRankUp
              ? "border-sky-400/70 dark:border-sky-400/60"
              : "border-amber-400/55 dark:border-amber-400/45"
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/40 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
            <Award className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-50 truncate">
              {rewardToast.title}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {rewardToast.detail}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRewardToast(null)}
            aria-label="Dismiss notification"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default App;
