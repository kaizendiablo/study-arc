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

export interface StudySessionLog {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  minutes: number;
  xpEarned: number;
  notes: string;
  completedAt: string;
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
  lastStudyDate: string | null;
  schemaVersion: number;
  activities: ActivityItem[];
  updatedAt: string;
}

export interface UserPreferences {
  dailyGoalMinutes: number;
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

export type ActiveTab = "overview" | "syllabus" | "focus" | "ai-lab";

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
  };
}
