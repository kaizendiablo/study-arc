import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Clock,
  LayoutDashboard,
  Moon,
  Play,
  Sparkles,
  Sun,
} from "lucide-react";
import { CHAPTERS, SUBJECTS, getSubjectById } from "./data/curriculum";
import type {
  ActiveTab,
  ChapterDef,
  MilestoneKey,
  StudyArcState,
  SubjectId,
} from "./types";
import {
  MILESTONE_LABELS,
  MILESTONE_XP,
  STORAGE_KEY,
  createEmptyState,
  getInitialState,
  getOverallReadiness,
  getRankForXp,
  getSubjectStats,
  updateStreakState,
} from "./utils/gamification";
import { OverviewView } from "./components/OverviewView";
import { SyllabusView } from "./components/SyllabusView";
import { FocusTimerView } from "./components/FocusTimerView";
import { AiLabView } from "./components/AiLabView";

export function App() {
  const [state, setState] = useState<StudyArcState>(() => getInitialState());
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [syllabusSubject, setSyllabusSubject] = useState<SubjectId | "all">("all");
  const [targetChapter, setTargetChapter] = useState<ChapterDef>(CHAPTERS[0]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state]);

  useEffect(() => {
    const root = document.documentElement;
    if (state.darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [state.darkMode]);

  const handleToggleMilestone = useCallback(
    (chapter: ChapterDef, key: MilestoneKey) => {
      setState((prev) => {
        const current = prev.progress[chapter.id] ?? {
          concepts: false,
          ncert: false,
          pyqs: false,
        };
        const nextChecked = !current[key];
        const xpDelta = nextChecked ? MILESTONE_XP[key] : -MILESTONE_XP[key];
        const nextXp = Math.max(0, prev.xp + xpDelta);
        const subj = getSubjectById(chapter.subjectId);
        const streak = nextChecked
          ? updateStreakState(prev)
          : { streakDays: prev.streakDays, lastStudyDate: prev.lastStudyDate };

        const nextActivities = nextChecked
          ? [
              {
                id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                label: `${subj.shortName} · ${MILESTONE_LABELS[key]}`,
                detail: chapter.title,
                xp: MILESTONE_XP[key],
                timestamp: new Date().toISOString(),
              },
              ...prev.activities,
            ].slice(0, 25)
          : prev.activities;

        return {
          ...prev,
          xp: nextXp,
          streakDays: streak.streakDays,
          lastStudyDate: streak.lastStudyDate,
          progress: {
            ...prev.progress,
            [chapter.id]: {
              ...current,
              [key]: nextChecked,
            },
          },
          activities: nextActivities,
        };
      });
    },
    []
  );

  const handleLogSession = useCallback(
    (payload: {
      subjectId: SubjectId;
      chapterId: string;
      chapterTitle: string;
      minutes: number;
      notes: string;
    }) => {
      const earnedXp = Math.max(10, payload.minutes * 2);
      setState((prev) => {
        const streak = updateStreakState(prev);
        const subj = getSubjectById(payload.subjectId);
        return {
          ...prev,
          xp: prev.xp + earnedXp,
          streakDays: streak.streakDays,
          lastStudyDate: streak.lastStudyDate,
          sessions: [
            {
              id: `sess-${Date.now()}`,
              subjectId: payload.subjectId,
              chapterId: payload.chapterId,
              chapterTitle: payload.chapterTitle,
              minutes: payload.minutes,
              xpEarned: earnedXp,
              notes: payload.notes,
              completedAt: new Date().toISOString(),
            },
            ...prev.sessions,
          ].slice(0, 50),
          activities: [
            {
              id: `act-${Date.now()}`,
              label: `Focus Block · ${subj.shortName}`,
              detail: `${payload.minutes}m · ${payload.chapterTitle}`,
              xp: earnedXp,
              timestamp: new Date().toISOString(),
            },
            ...prev.activities,
          ].slice(0, 25),
        };
      });
    },
    []
  );

  const handleAwardQuizXp = useCallback((xp: number, detail: string) => {
    setState((prev) => {
      const streak = updateStreakState(prev);
      return {
        ...prev,
        xp: prev.xp + xp,
        streakDays: streak.streakDays,
        lastStudyDate: streak.lastStudyDate,
        activities: [
          {
            id: `act-quiz-${Date.now()}`,
            label: "AI Board Quiz Completed",
            detail,
            xp,
            timestamp: new Date().toISOString(),
          },
          ...prev.activities,
        ].slice(0, 25),
      };
    });
  }, []);

  const handleSelectSubject = (subjId: SubjectId) => {
    setSyllabusSubject(subjId);
    setActiveTab("syllabus");
  };

  const handleStartFocusOnChapter = (chapter: ChapterDef) => {
    setTargetChapter(chapter);
    setActiveTab("focus");
  };

  const handleAskAiOnChapter = (chapter: ChapterDef) => {
    setTargetChapter(chapter);
    setActiveTab("ai-lab");
  };

  const rank = getRankForXp(state.xp);
  const readiness = getOverallReadiness(state.progress);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "syllabus", label: "Syllabus", icon: BookOpen },
    { id: "focus", label: "Focus Timer", icon: Clock },
    { id: "ai-lab", label: "AI Tutor & Quiz", icon: Sparkles },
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
            Class 12 Subjects
          </p>
          <div className="space-y-1">
            {SUBJECTS.map((subj) => {
              const stats = getSubjectStats(subj.id, state.progress);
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
              {state.xp} XP · {readiness}% Arc
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))
            }
            aria-label={state.darkMode ? "Switch to light mode" : "Switch to dark mode"}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            {state.darkMode ? (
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
              CBSE Class 12 <span aria-hidden="true">·</span> {activeTabTitle}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {state.xp} XP · {state.streakDays}d streak
            </span>
            <button
              type="button"
              onClick={() =>
                setState((prev) => ({ ...prev, darkMode: !prev.darkMode }))
              }
              aria-label="Toggle theme"
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {state.darkMode ? (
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
          {activeTab === "overview" ? (
            <OverviewView
              state={state}
              onSelectSubject={handleSelectSubject}
              onStartFocusOnChapter={handleStartFocusOnChapter}
              onAskAiOnChapter={handleAskAiOnChapter}
              onUpdateExamDate={(boardExamDate) =>
                setState((prev) => ({ ...prev, boardExamDate }))
              }
              onUpdateDailyGoal={(dailyGoalMinutes) =>
                setState((prev) => ({ ...prev, dailyGoalMinutes }))
              }
              onClearDemoProgress={() =>
                setState((prev) => createEmptyState(prev.darkMode))
              }
            />
          ) : null}

          {activeTab === "syllabus" ? (
            <SyllabusView
              selectedSubject={syllabusSubject}
              onSelectSubject={setSyllabusSubject}
              progress={state.progress}
              onToggleMilestone={handleToggleMilestone}
              onStartFocusOnChapter={handleStartFocusOnChapter}
              onAskAiOnChapter={handleAskAiOnChapter}
            />
          ) : null}

          {activeTab === "focus" ? (
            <FocusTimerView
              initialChapter={targetChapter}
              sessions={state.sessions}
              onLogSession={handleLogSession}
            />
          ) : null}

          {activeTab === "ai-lab" ? (
            <AiLabView
              initialChapter={targetChapter}
              onAwardQuizXp={handleAwardQuizXp}
            />
          ) : null}
        </main>
      </div>
    </div>
  );
}

export default App;
