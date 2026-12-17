export type SubjectId =
  | "physics"
  | "chemistry"
  | "mathematics"
  | "computer_science"
  | "english"
  | "physical_education";

export type MilestoneKey = "concepts" | "ncert" | "pyqs";

export interface ChapterMilestones {
  concepts: boolean;
  ncert: boolean;
  pyqs: boolean;
}

export interface ChapterDef {
  id: string;
  subjectId: SubjectId;
  unit: string;
  title: string;
  marksWeight: number;
  keyTopics: string[];
}

export interface SubjectDef {
  id: SubjectId;
  code: string;
  name: string;
  shortName: string;
  theoryMarks: number;
  practicalMarks: number;
  accentHex: string;
  accentTextClass: string;
  accentBgClass: string;
  accentStrokeClass: string;
}

export interface StudySessionLog {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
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

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  questionType: string;
}

export type ActiveTab = "overview" | "syllabus" | "focus" | "ai-lab";

export interface StudyArcState {
  xp: number;
  streakDays: number;
  lastStudyDate: string | null;
  dailyGoalMinutes: number;
  boardExamDate: string;
  darkMode: boolean;
  isDemoSeeded: boolean;
  progress: Record<string, ChapterMilestones>;
  sessions: StudySessionLog[];
  activities: ActivityItem[];
}
