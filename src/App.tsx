import React, { useCallback, useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  BookOpen,
  Clock,
  LayoutDashboard,
  Loader2,
  Moon,
  Play,
  Sun,
} from "lucide-react";
import { ACADEMIC_YEAR, SUBJECTS } from "./data/curriculum";
import type {
  ActiveTab,
  ChapterRecord,
  ProgressRecord,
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
  updateStreakFromProgress,
} from "./utils/gamification";
import { OverviewView } from "./components/OverviewView";
import { SyllabusView } from "./components/SyllabusView";
import { FocusTimerView } from "./components/FocusTimerView";

const EMPTY_PROGRESS: ProgressRecord = {
  id: "main",
  xp: 0,
  streakDays: 0,
  lastStudyDate: null,
  schemaVersion: 3,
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
  const progress =
    useLiveQuery(() => db.progress.get("main"), [], EMPTY_PROGRESS) ??
    EMPTY_PROGRESS;

  const handleLogSession = useCallback(
    async (payload: {
      subjectId: SubjectId;
      chapterId: string;
      chapterTitle: string;
      minutes: number;
      notes: string;
    }) => {
      await logStudySession(payload);
    },
    []
  );

  // Kept for backwards compatibility if progress activity needs direct recording
  void updateStreakFromProgress;

  const handleSelectSubject = (subjId: SubjectId) => {
    setSyllabusSubject(subjId);
    setActiveTab("syllabus");
  };

  const handleStartFocusOnChapter = (chapter: ChapterRecord) => {
    setTargetChapter(chapter);
    setActiveTab("focus");
  };

  const rank = getRankForXp(progress.xp);
  const readiness = getOverallReadinessFromChapters(subjects, chapters);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "syllabus", label: "Syllabus", icon: BookOpen },
    { id: "focus", label: "Focus Timer", icon: Clock },
  ];

  const activeTabTitle =
    navItems.find((n) => n.id === activeTab)?.label ?? "Overview";

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden lg:flex lg:w-[248px] lg:flex-col lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            Study Arc
          </button>
        </div>

        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? "bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 pt-4 pb-2 border-t border-slate-200 dark:border-slate-800 mt-2">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1 mb-2">
            {ACADEMIC_YEAR}
          </p>
          <div className="space-y-1">
            {subjects.map((subj) => {
              const stats = getSubjectProgressStats(subj.id, chapters);
              return (
                <button
                  key={subj.id}
                  type="button"
                  onClick={() => handleSelectSubject(subj.id)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <span className="truncate">{subj.shortName}</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {stats.percent}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-auto p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {rank.title}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {progress.xp} XP · {readiness}% Arc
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
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {preferences.darkMode ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-base font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              Study Arc
            </span>
            <span className="lg:hidden text-slate-300 dark:text-slate-700">/</span>
            <span className="text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap truncate">
              {ACADEMIC_YEAR} <span aria-hidden="true">·</span> {activeTabTitle}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {progress.xp} XP · {progress.streakDays}d streak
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
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("focus")}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-teal-700 hover:bg-teal-800 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Focus</span>
            </button>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="lg:hidden flex items-center gap-1 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  active
                    ? "bg-teal-50 dark:bg-teal-950/50 text-teal-800 dark:text-teal-300"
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
            <div className="bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-6 text-sm text-rose-800 dark:text-rose-200">
              Local database error: {dbError}
            </div>
          ) : !dbReady ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
              <span>Opening local study database...</span>
            </div>
          ) : (
            <>
              {activeTab === "overview" ? (
                <OverviewView
                  subjects={subjects}
                  chapters={chapters}
                  sessions={sessions}
                  progress={progress}
                  preferences={preferences}
                  onSelectSubject={handleSelectSubject}
                  onStartFocusOnChapter={handleStartFocusOnChapter}
                  onUpdateExamDate={(boardExamDate) =>
                    setPreferences((prev) => ({ ...prev, boardExamDate }))
                  }
                  onUpdateDailyGoal={(dailyGoalMinutes) =>
                    setPreferences((prev) => ({ ...prev, dailyGoalMinutes }))
                  }
                  onPreferencesRestored={(restored) => setPreferences(restored)}
                />
              ) : null}

              {activeTab === "syllabus" ? (
                <SyllabusView
                  subjects={subjects}
                  chapters={chapters}
                  missions={missions}
                  selectedSubject={syllabusSubject}
                  onSelectSubject={setSyllabusSubject}
                  onStartFocusOnChapter={handleStartFocusOnChapter}
                />
              ) : null}

              {activeTab === "focus" ? (
                <FocusTimerView
                  subjects={subjects}
                  chapters={chapters}
                  initialChapter={targetChapter}
                  sessions={sessions}
                  onLogSession={handleLogSession}
                />
              ) : null}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
