export type SubjectId =
  | "physics"
  | "chemistry"
  | "mathematics"
  | "computer_science"
  | "english"
  | "physical_education";

export type ChapterStatus =
  | "Not Started"
  | "Learning"
  | "Practised"
  | "Mastered";

export type MissionKey = "concepts" | "ncert" | "pyqs";

export interface ChapterMilestones {
  concepts: boolean;
  ncert: boolean;
  pyqs: boolean;
}

export interface SubjectRecord {
  id: SubjectId;
  code: string;
  name: string;
  shortName: string;
  academicYear: string;
  theoryMarks: number;
  practicalMarks: number;
  order: number;
  accentHex: string;
  accentTextClass: string;
  accentBgClass: string;
  accentStrokeClass: string;
}

export interface ChapterRecord {
  id: string;
  subjectId: SubjectId;
  unit: string;
  title: string;
  status: ChapterStatus;
  progressPercent: number;
  notes: string;
  marksWeight: number;
  keyTopics: string[];
  isPlaceholder: boolean;
  academicYear: string;
  order: number;
  updatedAt: string;
}

export interface MissionRecord {
  id: string;
  chapterId: string;
  subjectId: SubjectId;
  key: MissionKey;
  title: string;
  xp: number;
  completed: boolean;
  completedAt: string | null;
}

export type ChapterReferenceStatus = "linked" | "unavailable";

export type FocusMode = "pomodoro" | "deep" | "custom" | "short_break" | "long_break";

export interface StudySessionLog {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  mode?: Exclude<FocusMode, "short_break" | "long_break">;
  plannedMinutes?: number;
  minutes: number;
  xpEarned: number;
  notes: string;
  completedAt: string;
}

export type TaskPriority = "Low" | "Medium" | "High";
export type TaskStatus = "pending" | "completed";

export interface StudyTaskRecord {
  id: string;
  title: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  plannedDate: string; // YYYY-MM-DD (local date)
  plannedMinutes: number;
  priority: TaskPriority;
  status: TaskStatus;
  notes: string;
  completedAt: string | null;
  xpAwardedAmount?: number;
  xpGrantTransactionId?: string | null;
  xpToggleCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface RevisionHistoryEntry {
  cycle: number;
  intervalDays: number;
  scheduledFor: string; // YYYY-MM-DD
  completedDate: string; // YYYY-MM-DD
  completedAt: string; // ISO timestamp
  notes?: string;
}

export interface RevisionItemRecord {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  cycleIndex: number; // 0..4 corresponding to [1, 3, 7, 14, 30]
  intervalDays: number;
  nextDueDate: string; // YYYY-MM-DD
  lastCompletedDate: string | null; // YYYY-MM-DD
  status: "scheduled" | "completed_cycle";
  history: RevisionHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export type XpSourceType =
  | "focus_session"
  | "chapter_mission"
  | "study_task"
  | "study_task_reversal"
  | "daily_goal"
  | "weekly_goal"
  | "revision"
  | "legacy_baseline";

export interface XpTransactionRecord {
  id: string;
  sourceKey: string;
  sourceType: XpSourceType;
  taskId?: string;
  relatedTransactionId?: string | null;
  amount: number;
  label: string;
  detail: string;
  createdAt: string;
}

export interface PracticeLogRecord {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  correctCount: number;
  totalCount: number;
  accuracyPercent: number;
  notes: string;
  recordedAt: string;
}

export interface ActivityItem {
  id: string;
  label: string;
  detail: string;
  xp: number;
  timestamp: string;
}

export interface ProgressRecord {
  id: "main";
  xp: number;
  streakDays: number;
  longestStreakDays?: number;
  lastStudyDate: string | null;
  schemaVersion: number;
  activities: ActivityItem[];
  updatedAt: string;
}

export interface UserPreferences {
  dailyGoalMinutes: number;
  streakMinMinutes?: number;
  boardExamDate: string;
  darkMode: boolean;
}

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  questionType: string;
}

export type ActiveTab =
  | "overview"
  | "planner"
  | "syllabus"
  | "revisions"
  | "focus"
  | "ai-lab";

export interface StudyArcBackup {
  schema: "study-arc-backup";
  version: number;
  academicYear: string;
  exportedAt: string;
  preferences: UserPreferences;
  data: {
    subjects: SubjectRecord[];
    chapters: ChapterRecord[];
    missions: MissionRecord[];
    studySessions: StudySessionLog[];
    progress: ProgressRecord;
    studyTasks?: StudyTaskRecord[];
    revisionItems?: RevisionItemRecord[];
    xpTransactions?: XpTransactionRecord[];
    practiceLogs?: PracticeLogRecord[];
  };
}
