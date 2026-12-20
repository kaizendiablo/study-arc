import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileStack,
  Globe,
  GraduationCap,
  LayoutDashboard,
  ListChecks,
  Menu,
  Moon,
  Play,
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import { ACADEMIC_YEAR, SUBJECTS } from "./data/curriculum";
import type {
  AcademicLevelNumber,
  ActiveTab,
  ChapterRecord,
  FocusMode,
  ProgressRecord,
  StudyTaskRecord,
  SubjectId,
  UserPreferences,
} from "./types";
import {
  type CompleteResetResult,
  db,
  initializeStudyDatabase,
  logStudySession,
  recordCurriculumCheckState,
  recordProgressionTransitionIfChanged,
  resetDatabaseToCleanPlaceholders,
  syncCurriculumFromManifest,
} from "./db/studyArcDb";
import { createInitialCurriculumMeta } from "./curriculum/curriculumSyncEngine";
import {
  fetchCurriculumManifestWithCache,
  getConfiguredManifestUrl,
  triggerServerLiveCheck,
} from "./curriculum/manifestClient";
import { buildCentralAcademicSnapshot } from "./academic/academicEngine";
import {
  createDefaultProgressionPolicy,
  createDefaultStudentProfile,
} from "./academic/academicProgression";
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
import { LazyViewContainer } from "./components/LazyViewBoundary";
import { RankEmblem } from "./components/RankEmblem";
import type { QuestionForgeLaunchContext } from "./components/QuestionForgeView";
import type { FocusLaunchPlan } from "./components/FocusTimerView";

const PlannerView = React.lazy(() =>
  import("./components/PlannerView").then((m) => ({ default: m.PlannerView }))
);
const SyllabusView = React.lazy(() =>
  import("./components/SyllabusView").then((m) => ({ default: m.SyllabusView }))
);
const QuestionForgeView = React.lazy(() =>
  import("./components/QuestionForgeView").then((m) => ({
    default: m.QuestionForgeView,
  }))
);
const ExamCentreView = React.lazy(() =>
  import("./components/ExamCentreView").then((m) => ({
    default: m.ExamCentreView,
  }))
);
const RevisionsView = React.lazy(() =>
  import("./components/RevisionsView").then((m) => ({ default: m.RevisionsView }))
);
const FocusTimerView = React.lazy(() =>
  import("./components/FocusTimerView").then((m) => ({ default: m.FocusTimerView }))
);
const AcademicLevelView = React.lazy(() =>
  import("./components/AcademicLevelView").then((m) => ({
    default: m.AcademicLevelView,
  }))
);
const CurriculumIntelligenceView = React.lazy(() =>
  import("./components/CurriculumIntelligenceView").then((m) => ({
    default: m.CurriculumIntelligenceView,
  }))
);
const StudentProfileView = React.lazy(() =>
  import("./components/StudentProfileView").then((m) => ({
    default: m.StudentProfileView,
  }))
);

const EMPTY_PROGRESS: ProgressRecord = {
  id: "main",
  xp: 0,
  streakDays: 0,
  longestStreakDays: 0,
  lastStudyDate: null,
  schemaVersion: 8,
  activities: [],
  updatedAt: "",
};

const EMPTY_QUESTIONS_INPUT: never[] = [];
const EMPTY_TASKS_INPUT: never[] = [];
const DEFAULT_PROFILE_FALLBACK = createDefaultStudentProfile(120);
const DEFAULT_POLICY_FALLBACK = createDefaultProgressionPolicy();
const DEFAULT_CURRICULUM_META = createInitialCurriculumMeta();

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
  const [questionLaunchContext, setQuestionLaunchContext] =
    useState<QuestionForgeLaunchContext | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [rewardToast, setRewardToast] = useState<{
    id: number;
    title: string;
    detail: string;
    isLevelOrRankUp: boolean;
  } | null>(null);

  const [isRefreshingCurriculum, setIsRefreshingCurriculum] = useState(false);
  const [curriculumRefreshNotice, setCurriculumRefreshNotice] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [resetEpoch, setResetEpoch] = useState(0);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const baselineLoadedRef = useRef(false);
  const startupCurriculumSyncRef = useRef(false);
  const curriculumRefreshLockRef = useRef(false);
  const isResettingRef = useRef(false);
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

  // Shared core live queries (required by sidebar, header, and Central Academic Engine)
  const subjects =
    useLiveQuery(() => db.subjects.orderBy("order").toArray(), [], SUBJECTS) ??
    SUBJECTS;
  const chapters =
    useLiveQuery(() => db.chapters.toArray(), [], []) ?? [];
  const sessions =
    useLiveQuery(
      () => db.studySessions.orderBy("completedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const revisions =
    useLiveQuery(() => db.revisionItems.toArray(), [], []) ?? [];
  const practiceLogs =
    useLiveQuery(
      () => db.practiceLogs.orderBy("recordedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const progress =
    useLiveQuery(() => db.progress.get("main"), [], EMPTY_PROGRESS) ??
    EMPTY_PROGRESS;

  // Shared Phase 4 engine queries
  const studentProfile =
    useLiveQuery(
      () => db.studentProfile.get("main"),
      [],
      DEFAULT_PROFILE_FALLBACK
    ) ?? DEFAULT_PROFILE_FALLBACK;
  const progressionPolicy =
    useLiveQuery(
      () => db.progressionPolicy.get("default"),
      [],
      DEFAULT_POLICY_FALLBACK
    ) ?? DEFAULT_POLICY_FALLBACK;
  const latestLoggedLevel =
    useLiveQuery(
      () =>
        db.academicProgressionHistory
          .orderBy("achievedAt")
          .reverse()
          .first()
          .then((row) => row?.toLevel ?? 1),
      [],
      1
    ) ?? 1;
  const exams =
    useLiveQuery(() => db.exams.orderBy("examDate").toArray(), [], []) ?? [];
  const chapterDependencies =
    useLiveQuery(() => db.chapterDependencies.toArray(), [], []) ?? [];
  const prerequisiteUnlocks =
    useLiveQuery(() => db.prerequisiteUnlocks.toArray(), [], []) ?? [];
  const questionAttempts =
    useLiveQuery(
      () => db.questionAttempts.orderBy("attemptedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const assessmentResults =
    useLiveQuery(
      () => db.assessmentResults.orderBy("completedAt").reverse().toArray(),
      [],
      []
    ) ?? [];
  const mistakes =
    useLiveQuery(() => db.mistakes.orderBy("createdAt").reverse().toArray(), [], []) ??
    [];

  // Shared lightweight curriculum metadata & scalar pending badge count
  const curriculumMeta =
    useLiveQuery(
      () => db.curriculumMeta.get("main"),
      [],
      DEFAULT_CURRICULUM_META
    ) ?? DEFAULT_CURRICULUM_META;
  const pendingCurriculumUpdatesCount =
    useLiveQuery(() => db.curriculumPendingUpdates.count(), [], 0) ?? 0;

  const runManifestCheckAndSync = useCallback(
    async (options?: { attemptLiveServer?: boolean; force?: boolean; silent?: boolean }) => {
      if (isResettingRef.current || curriculumRefreshLockRef.current) return;
      curriculumRefreshLockRef.current = true;
      setIsRefreshingCurriculum(true);

      try {
        const latestMeta =
          (await db.curriculumMeta.get("main")) ?? createInitialCurriculumMeta();
        const manifestUrl = getConfiguredManifestUrl();

        if (options?.attemptLiveServer) {
          const live = await triggerServerLiveCheck(latestMeta.localCurriculumVersion);
          if (live.available && live.anyNetworkSuccess && live.manifest) {
            const syncRes = await syncCurriculumFromManifest({
              manifest: live.manifest,
              manifestUrl: "/api/curriculum/manifest",
              force: options.force,
            });
            setCurriculumRefreshNotice({
              type: live.failures.length > 0 ? "warning" : "success",
              message: syncRes.skippedDuplicate
                ? `Official CBSE check complete — curriculum ${syncRes.manifestVersion} is up to date.${live.failures.length > 0 ? ` (${live.failures.length} non-fatal source warning)` : ""}`
                : `Synchronized official CBSE ${syncRes.academicYear} (${syncRes.manifestVersion}): ${syncRes.appliedCount} Category A applied, ${syncRes.awaitingApprovalCount} awaiting approval.`,
            });
            return;
          }
          if (live.available && !live.anyNetworkSuccess) {
            if (!latestMeta.localCurriculumVersion && live.manifest) {
              await syncCurriculumFromManifest({
                manifest: live.manifest,
                manifestUrl: "/api/curriculum/manifest",
                force: false,
              });
            }
            const errMsg =
              live.error ??
              "Official cbseacademic.nic.in sources did not respond. Using cached verified manifest.";
            await recordCurriculumCheckState({
              connectionStatus: "offline",
              manifestUrl: "/api/curriculum/manifest",
              error: errMsg,
            });
            setCurriculumRefreshNotice({
              type: "warning",
              message: errMsg,
            });
            return;
          }
        }

        const outcome = await fetchCurriculumManifestWithCache({
          manifestUrl,
          previousEtag: options?.force ? null : latestMeta.lastManifestEtag,
        });

        if (outcome.status === "updated") {
          const syncRes = await syncCurriculumFromManifest({
            manifest: outcome.manifest,
            manifestUrl: outcome.manifestUrl,
            etag: outcome.etag,
            force: options?.force,
          });
          if (!options?.silent || !syncRes.skippedDuplicate) {
            setCurriculumRefreshNotice({
              type: "success",
              message: syncRes.skippedDuplicate
                ? `Curriculum manifest ${syncRes.manifestVersion} verified (no structural changes).`
                : `Verified CBSE ${syncRes.academicYear} (${syncRes.manifestVersion}) synced: ${syncRes.appliedCount} Category A changes applied, ${syncRes.awaitingApprovalCount} pending review.`,
            });
          }
        } else if (outcome.status === "not_modified") {
          await recordCurriculumCheckState({
            connectionStatus: "connected",
            manifestUrl: outcome.manifestUrl,
            etag: outcome.etag,
            error: null,
          });
          if (!options?.silent) {
            setCurriculumRefreshNotice({
              type: "success",
              message: "Up to date — CBSE curriculum manifest unchanged (HTTP 304 Not Modified).",
            });
          }
        } else {
          await recordCurriculumCheckState({
            connectionStatus: outcome.status,
            manifestUrl: outcome.manifestUrl,
            error: outcome.error,
          });
          if (!options?.silent) {
            setCurriculumRefreshNotice({
              type: outcome.status === "offline" ? "warning" : "error",
              message: outcome.error,
            });
          }
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Unexpected curriculum sync failure.";
        await recordCurriculumCheckState({
          connectionStatus: "error",
          manifestUrl: getConfiguredManifestUrl(),
          error: message,
        }).catch(() => undefined);
        if (!options?.silent) {
          setCurriculumRefreshNotice({
            type: "error",
            message,
          });
        }
      } finally {
        curriculumRefreshLockRef.current = false;
        setIsRefreshingCurriculum(false);
      }
    },
    []
  );

  // Automatic startup curriculum manifest check (runs once after DB hydration; graceful offline fallback)
  useEffect(() => {
    if (!dbReady || startupCurriculumSyncRef.current) return;
    startupCurriculumSyncRef.current = true;
    void runManifestCheckAndSync({
      attemptLiveServer: false,
      force: false,
      silent: true,
    });
  }, [dbReady, runManifestCheckAndSync]);

  // Only dailyGoalMinutes affects buildCentralAcademicSnapshot (darkMode/examDate/streakMinMinutes do not).
  const engineDailyGoalMinutes = preferences.dailyGoalMinutes;
  const centralSnapshot = useMemo(
    () =>
      buildCentralAcademicSnapshot({
        profile: studentProfile,
        policy: progressionPolicy,
        subjects,
        chapters,
        dependencies: chapterDependencies,
        unlocks: prerequisiteUnlocks,
        questions: EMPTY_QUESTIONS_INPUT,
        questionAttempts,
        assessmentResults,
        mistakes,
        sessions,
        revisions,
        practiceLogs,
        tasks: EMPTY_TASKS_INPUT,
        exams,
        progress: EMPTY_PROGRESS,
        preferences: {
          dailyGoalMinutes: engineDailyGoalMinutes,
          boardExamDate: "",
          darkMode: false,
        },
      }),
    [
      studentProfile,
      progressionPolicy,
      subjects,
      chapters,
      chapterDependencies,
      prerequisiteUnlocks,
      questionAttempts,
      assessmentResults,
      mistakes,
      sessions,
      revisions,
      practiceLogs,
      exams,
      engineDailyGoalMinutes,
    ]
  );

  // Record hybrid academic progression milestones persistently when earned
  useEffect(() => {
    if (!dbReady || chapters.length === 0) return;
    if (centralSnapshot.progression.currentLevel > latestLoggedLevel) {
      const hasLevelPass = centralSnapshot.progression.passedLevelAssessments.includes(
        centralSnapshot.progression.currentLevel
      );
      void recordProgressionTransitionIfChanged({
        currentLevel: centralSnapshot.progression.currentLevel,
        currentTitle: centralSnapshot.progression.currentRule.title,
        syllabusCompletionPercent:
          centralSnapshot.progression.syllabusCompletionPercent,
        demonstratedMasteryPercent:
          centralSnapshot.progression.demonstratedMasteryPercent,
        trigger: hasLevelPass ? "level_assessment" : "milestone_reached",
      });
    }
  }, [
    dbReady,
    chapters.length,
    latestLoggedLevel,
    centralSnapshot.progression.currentLevel,
    centralSnapshot.progression.currentRule.title,
    centralSnapshot.progression.syllabusCompletionPercent,
    centralSnapshot.progression.demonstratedMasteryPercent,
    centralSnapshot.progression.passedLevelAssessments,
  ]);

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

  const handleResetApplication = useCallback(async (): Promise<CompleteResetResult> => {
    if (isResettingRef.current) {
      throw new Error("A database reset is already in progress.");
    }

    isResettingRef.current = true;
    try {
      // Wait briefly if an automatic startup curriculum check is finishing so reset does not race or spuriously fail.
      const waitStart = Date.now();
      while (curriculumRefreshLockRef.current && Date.now() - waitStart < 5000) {
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
      if (curriculumRefreshLockRef.current) {
        throw new Error(
          "Curriculum synchronization is currently running. Please wait a moment and try resetting again."
        );
      }

      const result = await resetDatabaseToCleanPlaceholders(db, {
        clearLocalStorage: true,
      });

      // Re-arm XP baseline before Dexie live query pushes 0 XP so no false reversal toast fires.
      baselineLoadedRef.current = false;
      prevXpRef.current = 0;
      prevLevelRef.current = 1;
      prevRankLevelRef.current = 1;

      setPreferences(result.defaultPreferences);
      setActiveTab("overview");
      setSyllabusSubject("all");
      setTargetChapter(null);
      setFocusLaunchPlan(null);
      setQuestionLaunchContext(null);
      setRewardToast(null);
      setCurriculumRefreshNotice(null);
      setMobileDrawerOpen(false);
      setResetNotice(
        result.preservedOfficialChaptersCount > 0
          ? `Complete reset finished: cleared all personal records (${result.clearedUserStoreCount} user stores emptied, 0 XP) and preserved ${result.preservedOfficialChaptersCount} verified official CBSE chapters with fresh progress.`
          : `Complete reset finished: cleared all personal records (${result.clearedUserStoreCount} user stores emptied, 0 XP) and restored ${result.restoredChaptersCount} clean starter chapters.`
      );
      setResetEpoch((n) => n + 1);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "auto" });
      }
      return result;
    } finally {
      isResettingRef.current = false;
    }
  }, []);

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

  const handlePracticeChapter = (chapter: ChapterRecord, topic?: string) => {
    setQuestionLaunchContext({
      key: Date.now(),
      subjectId: chapter.subjectId,
      chapterId: chapter.id,
      topic,
      mode: topic ? "topic_practice" : "chapter_practice",
    });
    setActiveTab("questions");
    setMobileDrawerOpen(false);
  };

  const handleStartLevelAssessment = (targetLevel: AcademicLevelNumber) => {
    setQuestionLaunchContext({
      key: Date.now(),
      mode: "level_assessment",
      targetLevel,
    });
    setActiveTab("questions");
    setMobileDrawerOpen(false);
  };

  const rank = useMemo(() => getRankForXp(progress.xp), [progress.xp]);
  const levelInfo = useMemo(() => getPlayerLevelInfo(progress.xp), [progress.xp]);
  const readiness = useMemo(
    () => getOverallReadinessFromChapters(subjects, chapters),
    [subjects, chapters]
  );
  const streakResult = useMemo(
    () =>
      calculateStudyStreak({
        sessions,
        minDailyMinutes: preferences.streakMinMinutes ?? 25,
        previousLongestStreak: progress.longestStreakDays ?? progress.streakDays,
      }),
    [sessions, preferences.streakMinMinutes, progress.longestStreakDays, progress.streakDays]
  );
  const subjectStatsMap = useMemo(() => {
    const map = new Map<SubjectId, ReturnType<typeof getSubjectProgressStats>>();
    for (const subj of subjects) {
      map.set(subj.id, getSubjectProgressStats(subj.id, chapters));
    }
    return map;
  }, [subjects, chapters]);

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount?: number;
  }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "planner", label: "Planner", icon: ListChecks },
    { id: "syllabus", label: "Syllabus", icon: BookOpen },
    { id: "questions", label: "Question Forge", icon: Sparkles },
    { id: "exams", label: "Exam Centre", icon: FileStack },
    { id: "revisions", label: "Revisions", icon: CalendarClock },
    { id: "focus", label: "Focus Timer", icon: Clock },
    { id: "academic", label: "Academic Level", icon: GraduationCap },
    {
      id: "curriculum",
      label: "Curriculum Sync",
      icon: Globe,
      badgeCount: pendingCurriculumUpdatesCount,
    },
    { id: "profile", label: "Profile", icon: User },
  ];

  const activeTabTitle =
    navItems.find((n) => n.id === activeTab)?.label ?? "Overview";
  const displayAcademicYear = curriculumMeta.academicYear || ACADEMIC_YEAR;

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
              <span className="flex-1 text-left">{item.label}</span>
              {item.badgeCount && item.badgeCount > 0 ? (
                <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  {item.badgeCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      <div className="px-4 pt-4 pb-3 border-t border-slate-200/80 dark:border-slate-800/80 mt-2 overflow-y-auto">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 px-1 mb-2">
          {displayAcademicYear}
        </p>
        <div className="space-y-1">
          {subjects.map((subj) => {
            const stats = subjectStatsMap.get(subj.id) ?? { percent: 0 };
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
        <button
          type="button"
          onClick={() => {
            setActiveTab("profile");
            onNavigate?.();
          }}
          className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
        >
          <RankEmblem level={rank.level} size={36} />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              {studentProfile.name} · {centralSnapshot.progression.currentRule.title}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {progress.xp} XP · {readiness}% Arc
            </div>
          </div>
        </button>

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
              {displayAcademicYear} <span aria-hidden="true">·</span> {activeTabTitle}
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
            <div key={`${activeTab}-${resetEpoch}`} className="animate-panel-enter space-y-6">
              {resetNotice ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="p-3.5 rounded-xl border bg-sky-50 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-200 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{resetNotice}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResetNotice(null)}
                    aria-label="Dismiss reset confirmation"
                    className="p-0.5 rounded text-sky-700/80 dark:text-sky-300/80 hover:text-sky-900 dark:hover:text-sky-100 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : null}

              {activeTab === "overview" ? (
                <OverviewView
                  snapshot={centralSnapshot}
                  subjects={subjects}
                  chapters={chapters}
                  sessions={sessions}
                  revisions={revisions}
                  mistakes={mistakes}
                  exams={exams}
                  practiceLogs={practiceLogs}
                  progress={progress}
                  preferences={preferences}
                  curriculumMeta={curriculumMeta}
                  pendingCurriculumUpdatesCount={pendingCurriculumUpdatesCount}
                  isRefreshingCurriculum={isRefreshingCurriculum}
                  onRefreshCurriculum={() =>
                    runManifestCheckAndSync({
                      attemptLiveServer: true,
                      force: false,
                      silent: false,
                    })
                  }
                  onSelectSubject={handleSelectSubject}
                  onNavigateTab={setActiveTab}
                  onStartFocusOnChapter={handleStartFocusOnChapter}
                  onStartFocusFromTask={handleStartFocusFromTask}
                  onPracticeChapter={handlePracticeChapter}
                  onStartLevelAssessment={handleStartLevelAssessment}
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
                  onResetApplication={handleResetApplication}
                />
              ) : null}

              {activeTab === "planner" ? (
                <LazyViewContainer viewName="Planner">
                  <PlannerView
                    snapshot={centralSnapshot}
                    subjects={subjects}
                    chapters={chapters}
                    revisions={revisions}
                    mistakes={mistakes}
                    exams={exams}
                    onStartFocusFromTask={handleStartFocusFromTask}
                    onPracticeChapter={handlePracticeChapter}
                    onOpenRevisionsTab={() => setActiveTab("revisions")}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "syllabus" ? (
                <LazyViewContainer viewName="Syllabus">
                  <SyllabusView
                    snapshot={centralSnapshot}
                    subjects={subjects}
                    chapters={chapters}
                    sessions={sessions}
                    revisions={revisions}
                    practiceLogs={practiceLogs}
                    unlocks={prerequisiteUnlocks}
                    selectedSubject={syllabusSubject}
                    onSelectSubject={setSyllabusSubject}
                    onStartFocusOnChapter={handleStartFocusOnChapter}
                    onPracticeChapter={handlePracticeChapter}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "questions" ? (
                <LazyViewContainer viewName="Question Forge">
                  <QuestionForgeView
                    snapshot={centralSnapshot}
                    subjects={subjects}
                    chapters={chapters}
                    attempts={questionAttempts}
                    assessmentResults={assessmentResults}
                    mistakes={mistakes}
                    launchContext={questionLaunchContext}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "exams" ? (
                <LazyViewContainer viewName="Exam Centre">
                  <ExamCentreView
                    subjects={subjects}
                    chapters={chapters}
                    assessmentResults={assessmentResults}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "revisions" ? (
                <LazyViewContainer viewName="Revisions">
                  <RevisionsView
                    subjects={subjects}
                    chapters={chapters}
                    revisions={revisions}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "focus" ? (
                <LazyViewContainer viewName="Focus Timer">
                  <FocusTimerView
                    subjects={subjects}
                    chapters={chapters}
                    initialChapter={targetChapter}
                    launchPlan={focusLaunchPlan}
                    sessions={sessions}
                    onLogSession={handleLogSession}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "academic" ? (
                <LazyViewContainer viewName="Academic Level">
                  <AcademicLevelView
                    snapshot={centralSnapshot}
                    subjects={subjects}
                    chapters={chapters}
                    dependencies={chapterDependencies}
                    onStartLevelAssessment={handleStartLevelAssessment}
                    onGoToQuestionForge={() => setActiveTab("questions")}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "curriculum" ? (
                <LazyViewContainer viewName="Curriculum Sync">
                  <CurriculumIntelligenceView
                    meta={curriculumMeta}
                    subjects={subjects}
                    chapters={chapters}
                    isRefreshing={isRefreshingCurriculum}
                    refreshNotice={curriculumRefreshNotice}
                    onRefreshNow={() =>
                      runManifestCheckAndSync({
                        attemptLiveServer: true,
                        force: true,
                        silent: false,
                      })
                    }
                    onOpenSyllabusSubject={handleSelectSubject}
                  />
                </LazyViewContainer>
              ) : null}

              {activeTab === "profile" ? (
                <LazyViewContainer viewName="Student Profile">
                  <StudentProfileView
                    snapshot={centralSnapshot}
                    subjects={subjects}
                    sessions={sessions}
                    revisions={revisions}
                    attempts={questionAttempts}
                    progress={progress}
                    streakDays={streakResult.currentStreak}
                    longestStreakDays={streakResult.longestStreak}
                    onPracticeChapter={(ch) => handlePracticeChapter(ch)}
                    onOpenAcademicLevelView={() => setActiveTab("academic")}
                  />
                </LazyViewContainer>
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
