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

export type AdaptiveChapterState =
  | "Locked"
  | "Available"
  | "Learning"
  | "Practising"
  | "Revision Due"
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

export type CurriculumContentOrigin =
  | "official_cbse"
  | "internal_structured"
  | "ai_supplementary"
  | "user_added";

export interface ChapterRecord {
  id: string;
  subjectId: SubjectId;
  unit: string;
  title: string;
  status: ChapterStatus;
  progressPercent: number;
  notes: string;
  marksWeight: number;
  weightageVerified?: boolean;
  internalImportance?: "Core" | "High" | "Standard";
  keyTopics: string[];
  isPlaceholder: boolean;
  academicYear: string;
  order: number;
  updatedAt: string;
  // Phase 4.1 CBSE Curriculum Sync provenance & safe archival fields
  originType?: CurriculumContentOrigin;
  canonicalKey?: string;
  officialUnitCode?: string;
  subtopics?: string[];
  learningObjectives?: string[];
  practicalRequirements?: string[];
  assessmentComponents?: string[];
  prescribedBooks?: string[];
  sourceUrl?: string;
  sourceDocumentHash?: string;
  sourcePageReference?: string;
  archived?: boolean;
  archivedAt?: string | null;
  replacedByChapterId?: string | null;
  previousTitle?: string;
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
export type PlannerTaskType = "Learning" | "Practice" | "Assessment" | "Revision" | "Break";

export interface StudyTaskRecord {
  id: string;
  title: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  topic?: string;
  taskType?: PlannerTaskType;
  plannedDate: string; // YYYY-MM-DD (local date)
  plannedMinutes: number;
  priority: TaskPriority;
  recommendedQuestionCount?: number;
  difficulty?: QuestionDifficulty;
  reason?: string;
  completionCriteria?: string;
  source?: "manual" | "ai_planner" | "rule_planner" | "revision";
  status: TaskStatus;
  notes: string;
  completedAt: string | null;
  xpAwardedAmount?: number;
  xpGrantTransactionId?: string | null;
  xpToggleCount?: number;
  curriculumReviewFlag?: boolean;
  curriculumReviewReason?: string;
  scheduledStartTime?: string; // HH:MM (24h)
  scheduledEndTime?: string; // HH:MM (24h)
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
  understood?: boolean;
}

export interface RevisionItemRecord {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  chapterReferenceStatus?: ChapterReferenceStatus;
  topic?: string;
  recommendedMinutes?: number;
  recommendedQuestionCount?: number;
  revisionMethod?: string;
  selectionReason?: string;
  understood?: boolean | null;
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
  | "question_practice"
  | "diagnostic_pass"
  | "level_assessment_pass"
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

// ============================================================
// PHASE 4 — ADAPTIVE LEARNING OS TYPES
// ============================================================

export type AcademicLevelNumber = 1 | 2 | 3 | 4 | 5;
export type AcademicLevelTitle =
  | "INITIATE"
  | "APPRENTICE"
  | "SPECIALIST"
  | "ELITE"
  | "MASTER";

export interface AcademicLevelRequirementRule {
  level: AcademicLevelNumber;
  title: AcademicLevelTitle;
  subtitle: string;
  minSyllabusCompletionPercent: number;
  minDemonstratedMasteryPercent: number;
  minSubjectCoverageCount: number;
  minEvidenceChapters: number;
  requiredPrerequisitePasses: number;
  requiresLevelAssessment: boolean;
  levelAssessmentPassPercent: number;
  description: string;
}

export interface AcademicProgressionPolicyRecord {
  id: "default";
  version: number;
  updatedAt: string;
  levels: AcademicLevelRequirementRule[];
}

export interface AcademicProgressionHistoryRecord {
  id: string;
  fromLevel: AcademicLevelNumber;
  toLevel: AcademicLevelNumber;
  toTitle: AcademicLevelTitle;
  syllabusCompletionPercent: number;
  demonstratedMasteryPercent: number | null;
  trigger: "milestone_reached" | "level_assessment" | "policy_recalibration";
  achievedAt: string;
}

export interface StudentProfileRecord {
  id: "main";
  name: string;
  avatarId: string;
  classLevel: string;
  board: string;
  academicYear: string;
  configuredSubjects: SubjectId[];
  preferredSubjects: SubjectId[];
  dailyAvailableMinutes: number;
  targetExamGoal: string;
  createdAt: string;
  updatedAt: string;
}

export type ExamEventType =
  | "school_test"
  | "weekly_test"
  | "pre_board"
  | "board_mock"
  | "board_exam";

export interface ExamEventRecord {
  id: string;
  title: string;
  subjectId: SubjectId | "all";
  examDate: string; // YYYY-MM-DD
  targetChapterIds: string[];
  notes: string;
  // Dexie v8 additive exam metadata
  examType?: ExamEventType;
  durationMinutes?: number;
  totalMarks?: number;
  linkedBlueprintId?: string;
  linkedAssessmentId?: string;
  createdAt: string;
  updatedAt: string;
}

export type DependencyStrength = "required" | "recommended";

export interface ChapterDependencyRecord {
  id: string;
  chapterId: string;
  prerequisiteChapterId: string;
  requiredConcept: string;
  strength: DependencyStrength;
  minDiagnosticPercent: number;
  reason: string;
  verified: boolean;
  sourceLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrerequisiteUnlockRecord {
  id: string;
  chapterId: string;
  prerequisiteChapterId: string;
  method: "diagnostic" | "prerequisite_mastered" | "manual_override";
  scorePercent?: number;
  weakConcepts?: string[];
  warningAcknowledged?: boolean;
  unlockedAt: string;
}

export type QuestionCategory =
  | "MCQ"
  | "Assertion and Reason"
  | "Very Short Answer"
  | "Short Answer"
  | "Long Answer"
  | "Case-Based"
  | "Numerical Problem"
  | "Derivation"
  | "Application-Based"
  | "Programming"
  | "Subject-Specific";

export type QuestionDifficulty = "Easy" | "Medium" | "Hard" | "Board Level";

export type QuestionSourceType = "ai_generated" | "verified_pyq" | "manual_local";

export type QuestionVerificationStatus =
  | "official_verified"
  | "user_entered"
  | "unverified";

export interface QuestionRecord {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  topic: string;
  category: QuestionCategory;
  difficulty: QuestionDifficulty;
  marks: number;
  prompt: string;
  options?: string[];
  correctOptionIndex?: number;
  correctAnswerText: string;
  markingScheme: string[];
  explanation: string;
  conceptTags: string[];
  sourceType: QuestionSourceType;
  sourceNote: string;
  pyqYearLabel?: string;
  // Dexie v8 additive PYQ provenance & structure fields
  pyqPaperId?: string;
  pyqYear?: number;
  pyqSetLabel?: string;
  pyqPaperCode?: string;
  verificationStatus?: QuestionVerificationStatus;
  sourceUrl?: string;
  verifiedAt?: string;
  academicYear?: string;
  sectionTag?: string;
  // P5.7.1 additive official CBSE extraction fields (no schema bump)
  sourcePageNumber?: number;
  questionNumber?: string;
  hasInternalChoice?: boolean;
  internalChoiceText?: string;
  examType?: PyqExamType;
  collectionType?: PyqCollectionType;
  managedBy?: "official_cbse_sync" | "user";
  // P5.7.3 additive extraction provenance & review metadata (no schema bump)
  sourceDocumentName?: string;
  sourceArchiveUrl?: string;
  documentFingerprint?: string;
  extractionMethod?:
    | "pdf_text_direct"
    | "pdf_text_from_zip"
    | "ocr_low_confidence"
    | "manual_entry";
  extractionConfidence?: "high" | "medium" | "low";
  reviewStatus?:
    | "official_document_retrieved"
    | "question_extracted"
    | "extraction_reviewed"
    | "officially_verified";
  chapterMappingStatus?: "mapped" | "unmapped_pending_review";
  archived?: boolean;
  bookmarked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EvaluationResult {
  isCorrect: boolean | null;
  marksAwarded: number;
  maxMarks: number;
  expectedPoints: string[];
  missingConcepts: string[];
  calculationErrors: string[];
  incorrectReasoning: string[];
  suggestedCorrection: string;
  modelAnswer: string;
  evaluationMode: "deterministic" | "ai_assisted" | "rubric_fallback";
  confidenceLabel: string;
  disclaimer?: string;
}

export interface QuestionAttemptRecord {
  id: string;
  questionId: string;
  subjectId: SubjectId;
  chapterId: string;
  topic: string;
  category: QuestionCategory;
  difficulty: QuestionDifficulty;
  assessmentId?: string;
  studentAnswer: string;
  selectedOptionIndex?: number;
  isCorrect: boolean;
  marksAwarded: number;
  maxMarks: number;
  evaluation: EvaluationResult;
  timeSpentSeconds: number;
  timingSource?: "measured" | "estimated_uniform";
  attemptedAt: string;
}

export type AssessmentMode =
  | "chapter_practice"
  | "topic_practice"
  | "mixed_practice"
  | "timed_practice"
  | "diagnostic"
  | "level_assessment"
  | "weekly_test"
  | "board_mock"
  | "pyq_paper";

export interface AssessmentRecord {
  id: string;
  title: string;
  mode: AssessmentMode;
  subjectId: SubjectId | "all";
  chapterId?: string;
  prerequisiteChapterId?: string;
  targetChapterId?: string;
  targetLevel?: AcademicLevelNumber;
  questionIds: string[];
  timeLimitMinutes?: number;
  passPercent: number;
  status: "in_progress" | "completed";
  // Dexie v8 additive assessment lineage & eligibility metadata
  blueprintId?: string;
  examEventId?: string;
  userDefined?: boolean;
  attemptNumber?: number;
  retakeOfAssessmentId?: string;
  xpEligible?: boolean;
  countsForProgression?: boolean;
  countsForReadiness?: boolean;
  createdAt: string;
  completedAt?: string | null;
}

export interface EvaluationModeBreakdown {
  deterministic: number;
  ai_assisted: number;
  rubric_fallback: number;
}

export interface AssessmentResultRecord {
  id: string;
  assessmentId: string;
  mode: AssessmentMode;
  subjectId: SubjectId | "all";
  chapterId?: string;
  prerequisiteChapterId?: string;
  targetChapterId?: string;
  targetLevel?: AcademicLevelNumber;
  totalQuestions: number;
  correctCount: number;
  marksAwarded: number;
  maxMarks: number;
  scorePercent: number;
  passed: boolean;
  weakTopics: string[];
  durationSeconds: number;
  // Dexie v8 additive analytics & eligibility snapshot
  attemptNumber?: number;
  retakeOfAssessmentId?: string;
  evaluationModeBreakdown?: EvaluationModeBreakdown;
  xpEligible?: boolean;
  countsForProgression?: boolean;
  countsForReadiness?: boolean;
  completedAt: string;
}

export type MistakeCategory =
  | "Conceptual error"
  | "Calculation error"
  | "Formula error"
  | "Misreading the question"
  | "Incomplete answer"
  | "Time management"
  | "Programming or syntax error";

export interface MistakeRecord {
  id: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  topic: string;
  questionId: string;
  questionPrompt: string;
  attemptId: string;
  category: MistakeCategory;
  studentAnswer: string;
  correctAnswerOrExplanation: string;
  corrected: boolean;
  correctedAt: string | null;
  createdAt: string;
}

export interface ProposedScheduleBlock {
  tempId: string;
  title: string;
  subjectId: SubjectId;
  chapterId: string;
  chapterTitle: string;
  topic: string;
  taskType: PlannerTaskType;
  plannedDate: string;
  plannedMinutes: number;
  priority: TaskPriority;
  recommendedQuestionCount?: number;
  difficulty?: QuestionDifficulty;
  reason: string;
  completionCriteria: string;
  startTime?: string; // HH:MM
  endTime?: string; // HH:MM
  replacesTaskId?: string;
  isEssentialRevision?: boolean;
  isMockPrep?: boolean;
  accepted?: boolean;
  rejected?: boolean;
}

export interface ScheduleRecommendationRecord {
  id: string;
  scope: "daily" | "weekly";
  targetDate: string;
  dailyAvailableMinutes: number;
  engineMode: "ai_assisted" | "rule_based";
  summaryReason: string;
  instructions?: string;
  blocks: ProposedScheduleBlock[];
  status: "pending_approval" | "applied" | "dismissed";
  availabilityDate?: string;
  declaredStudyMinutes?: number;
  effectiveFreeMinutes?: number;
  bufferMinutes?: number;
  availabilityMode?: "low" | "normal" | "high";
  replacesPendingTasks?: boolean;
  replaceCandidateTaskIds?: string[];
  unscheduledPendingTasks?: Array<{
    taskId: string;
    title: string;
    chapterTitle: string;
    plannedDate: string;
    plannedMinutes: number;
  }>;
  unusedCapacityNote?: string;
  rescheduleTrigger?: string;
  clarificationWarnings?: string[];
  blockedCommitmentSummary?: string[];
  examStrategyNote?: string;
  createdAt: string;
  updatedAt: string;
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
  | "questions"
  | "exams"
  | "revisions"
  | "focus"
  | "academic"
  | "curriculum"
  | "profile"
  | "ai-lab";

// ============================================================
// PHASE 4.1 — SELF-UPDATING CBSE CURRICULUM INTELLIGENCE TYPES
// ============================================================

export type OfficialSourceType =
  | "curriculum_portal"
  | "curriculum_overview"
  | "subject_syllabus_pdf"
  | "reduced_modified_pdf"
  | "circulars_portal"
  | "assessment_notice";

export interface OfficialSourceEntry {
  id: string;
  name: string;
  url: string;
  sourceType: OfficialSourceType;
  subjectId?: SubjectId;
  subjectCode?: string;
  academicYear: string;
  description: string;
  enabled: boolean;
  checkFrequencyDays: number;
}

export type SourceMonitorStatus =
  | "verified"
  | "unchanged"
  | "failed"
  | "unverified"
  | "pending";

export interface SourceFetchState {
  sourceId: string;
  name: string;
  url: string;
  sourceType: OfficialSourceType;
  subjectId?: SubjectId;
  subjectCode?: string;
  status: SourceMonitorStatus;
  httpStatus?: number;
  etag?: string;
  lastModified?: string;
  sha256?: string;
  checkedAt?: string;
  lastSuccessAt?: string;
  errorMessage?: string;
  pageCount?: number;
}

export interface ExtractedTopicNode {
  title: string;
  subtopics: string[];
  pageReference: string;
}

export interface ExtractedChapterSpec {
  canonicalKey: string;
  subjectId: SubjectId;
  unitCode: string;
  unitTitle: string;
  chapterNumber?: number;
  chapterTitle: string;
  topics: ExtractedTopicNode[];
  officialWeightage: number | null;
  weightageNote?: string;
  learningObjectives: string[];
  practicalRequirements: string[];
  assessmentComponents: string[];
  prescribedBooks: string[];
  pageReference: string;
  originType: "official_cbse";
  extractionConfidence: "high" | "medium" | "low";
  sourceUrl: string;
  sourceDocumentHash: string;
}

export interface ExtractedSubjectSyllabus {
  subjectId: SubjectId;
  subjectCode: string;
  subjectName: string;
  academicYear: string;
  sourceUrl: string;
  documentHash: string;
  etag?: string;
  lastModified?: string;
  totalTheoryMarks: number | null;
  totalPracticalMarks: number | null;
  unitWeightages: Array<{ unitTitle: string; marks: number; pageReference: string }>;
  chapters: ExtractedChapterSpec[];
  practicalSummary: string[];
  assessmentDesign: string[];
  prescribedBooks: string[];
  learningOutcomes: string[];
  extractionWarnings: string[];
  extractionReliable: boolean;
  extractedAt: string;
}

export type CurriculumChangeType =
  | "new_chapter"
  | "removed_chapter"
  | "renamed_chapter"
  | "merged_or_split_chapter"
  | "topics_changed"
  | "practical_changed"
  | "assessment_changed"
  | "weightage_changed"
  | "academic_year_changed"
  | "manual_review_required";

export type CurriculumVerificationCategory = "A" | "B" | "C";

export type CurriculumUpdateStatus =
  | "detected"
  | "verified"
  | "awaiting_approval"
  | "applied"
  | "rejected";

export interface CurriculumChangeItem {
  id: string;
  subjectId: SubjectId | "all";
  subjectCode: string;
  changeType: CurriculumChangeType;
  category: CurriculumVerificationCategory;
  status: CurriculumUpdateStatus;
  affectedChapterKey?: string;
  affectedChapterTitle: string;
  affectedTopic?: string;
  oldValue: string;
  newValue: string;
  sourceUrl: string;
  sourceDocumentName: string;
  sourceDocumentHash: string;
  pageReference: string;
  confidenceLevel: number;
  confidenceLabel: "High" | "Medium" | "Low";
  explanation: string;
  proposedChapter?: ExtractedChapterSpec;
  renameTargetTitle?: string;
  detectedAt: string;
  resolvedAt?: string | null;
}

export interface CurriculumChangeReport {
  reportId: string;
  previousVersion: string | null;
  newVersion: string;
  academicYear: string;
  generatedAt: string;
  summary: string;
  changes: CurriculumChangeItem[];
  warnings: string[];
}

export interface CurriculumManifest {
  schema: "study-arc-cbse-manifest";
  manifestVersion: string;
  academicYear: string;
  generatedAt: string;
  sourcePortalUrl: string;
  generator: "github_actions" | "server_sync" | "baseline_extractor";
  subjects: Partial<Record<SubjectId, ExtractedSubjectSyllabus>>;
  sources: SourceFetchState[];
  changeReport?: CurriculumChangeReport;
  checksum: string;
}

export interface CurriculumMetaRecord {
  id: "main";
  localCurriculumVersion: string | null;
  latestAvailableVersion: string | null;
  academicYear: string;
  connectionStatus: "connected" | "offline" | "error" | "not_checked";
  lastCheckedAt: string | null;
  lastSuccessfulSyncAt: string | null;
  nextScheduledCheckAt: string | null;
  lastError: string | null;
  lastManifestUrl: string;
  lastManifestChecksum: string | null;
  lastManifestEtag: string | null;
}

export interface ChapterIdMappingRecord {
  id: string;
  subjectId: SubjectId;
  oldChapterId: string;
  oldTitle: string;
  newChapterId: string;
  newTitle: string;
  canonicalKey: string;
  mappedAt: string;
}

export interface CurriculumUpdateHistoryRecord {
  id: string;
  manifestVersion: string;
  changeId: string;
  subjectId: SubjectId | "all";
  changeType: CurriculumChangeType;
  category: CurriculumVerificationCategory;
  status: CurriculumUpdateStatus;
  summary: string;
  oldValue: string;
  newValue: string;
  sourceUrl: string;
  pageReference: string;
  recordedAt: string;
}

// ============================================================
// P5 AMENDMENT — PERSONAL AVAILABILITY & COMMITMENT MANAGER
// ============================================================

export type CommitmentCategory =
  | "school"
  | "coaching"
  | "shop"
  | "family"
  | "personal_project"
  | "travel"
  | "sleep_rest"
  | "other";

export type CommitmentFlexibility = "fixed" | "flexible";

export type DayScheduleType =
  | "school_day"
  | "coaching_day"
  | "holiday"
  | "weekend"
  | "custom";

export interface CommitmentItem {
  id: string;
  label: string;
  category: CommitmentCategory;
  flexibility: CommitmentFlexibility;
  startTime?: string | null; // HH:MM (24h)
  endTime?: string | null; // HH:MM (24h)
  durationMinutes?: number | null;
  ambiguous?: boolean;
  ambiguityReason?: string;
  cancelled?: boolean;
  source: "natural_language" | "manual" | "recurring" | "override";
}

export interface ClarificationPrompt {
  id: string;
  commitmentId?: string;
  field: "startTime" | "endTime" | "durationMinutes" | "studyBudget" | "general";
  question: string;
  resolved?: boolean;
}

export interface DailyAvailabilityRecord {
  date: string; // YYYY-MM-DD (Primary Key)
  dayType: DayScheduleType;
  totalFreeMinutes: number | null;
  declaredStudyMinutes: number;
  sleepMinutes: number;
  bufferMinutes: number;
  wakeTime: string; // HH:MM (24h)
  sleepTime: string; // HH:MM (24h)
  isOverride: boolean;
  rawPrompt?: string;
  unexpectedChangeNote?: string;
  commitments: CommitmentItem[];
  clarifications: ClarificationPrompt[];
  updatedAt: string;
}

export interface WeeklyDayTemplate {
  dayOfWeek: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = Sun, 6 = Sat
  label: string;
  dayType: Exclude<DayScheduleType, "custom">;
  defaultFreeMinutes: number;
  defaultStudyMinutes: number;
  sleepMinutes: number;
  bufferMinutes: number;
  wakeTime: string;
  sleepTime: string;
  commitments: CommitmentItem[];
}

export interface WeeklyAvailabilityProfileRecord {
  id: "main";
  days: WeeklyDayTemplate[];
  updatedAt: string;
}

export interface TimeWindowMinutes {
  startMin: number;
  endMin: number;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

// ============================================================
// PHASE 5 (SCHEMA v8 FOUNDATION) — MINIMAL EXAM & PYQ RECORDS
// ============================================================

export interface ExamBlueprintSection {
  id: string;
  label: string;
  marksPerQuestion: number;
  questionCount: number;
  questionIds: string[];
  internalChoicePairs?: Array<{ primaryQuestionId: string; alternateQuestionId: string }>;
}

export interface ExamBlueprintRecord {
  id: string;
  kind: "weekly_test" | "board_mock" | "pyq_paper" | "custom";
  title: string;
  subjectId: SubjectId | "all";
  chapterIds: string[];
  totalMarks: number;
  durationMinutes: number;
  difficulty: QuestionDifficulty | "Mixed";
  questionCount: number;
  sourcePolicy: "verified_pyq_only" | "mixed" | "generated_allowed";
  sections?: ExamBlueprintSection[];
  status: "draft" | "scheduled" | "completed" | "archived";
  scheduledDate?: string | null;
  userDefined: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExamDraftAnswerEntry {
  selectedOptionIndex?: number;
  studentAnswer?: string;
  mistakeCategory?: MistakeCategory;
  timeSpentSeconds?: number;
  flagged?: boolean;
}

export interface ExamDraftRecord {
  assessmentId: string;
  answers: Record<string, ExamDraftAnswerEntry>;
  selectedChoiceMap?: Record<string, string>;
  flaggedQuestionIds?: string[];
  remainingSeconds?: number | null;
  activeQuestionId?: string | null;
  startedAtMs?: number | null;
  updatedAt: string;
}

export type PyqExamType = "main_board" | "compartment";
export type PyqCollectionType = "board_pyq" | "sample_paper";
export type PyqIngestionStatus =
  | "official_source_confirmed"
  | "official_document_retrieved"
  | "text_extraction_completed"
  | "text_requires_review"
  | "unavailable_or_failed";

export interface PyqPaperRecord {
  id: string;
  subjectId: SubjectId;
  year: number;
  academicYear: string;
  paperSet: string;
  paperCode?: string;
  paperSeries?: string;
  title: string;
  totalMarks?: number;
  durationMinutes?: number;
  sourceUrl?: string;
  officialMarkingSchemeUrl?: string;
  sourceNote: string;
  verificationStatus: QuestionVerificationStatus;
  verifiedAt?: string;
  // P5.7.1 additive official CBSE archive fields (no schema bump)
  examType?: PyqExamType;
  collectionType?: PyqCollectionType;
  documentFormat?: "pdf" | "zip";
  contentLengthBytes?: number;
  etag?: string;
  lastModified?: string;
  fingerprint?: string;
  retrievedAt?: string;
  ingestionStatus?: PyqIngestionStatus;
  extractionNote?: string;
  extractedQuestionCount?: number;
  pageCount?: number;
  managedBy?: "official_cbse_sync" | "user";
  officialArchivePageUrl?: string;
  isAvailable?: boolean;
  // P5.7.3 additive ZIP extraction & audit metadata (no schema bump)
  archiveEntryName?: string;
  parentArchivePaperId?: string;
  extractedSetCount?: number;
  discoveredPdfCount?: number;
  skippedEntryNotes?: string[];
  extractionMethod?:
    | "pdf_text_direct"
    | "pdf_text_from_zip"
    | "mixed_sets"
    | "none_scanned_ocr_unavailable";
  extractionConfidence?: "high" | "medium" | "low";
  reviewStatus?:
    | "official_document_retrieved"
    | "question_extracted"
    | "extraction_reviewed"
    | "officially_verified";
  isScannedDocument?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfficialPyqInventorySlot {
  subjectId: SubjectId;
  year: number;
  mainBoardPaperId?: string;
  mainBoardStatus: PyqIngestionStatus | "missing";
  compartmentPaperId?: string;
  compartmentStatus: PyqIngestionStatus | "missing";
}

export interface OfficialPyqCatalogue {
  schema: "study-arc-cbse-pyq-catalogue";
  version: number;
  generatedAt: string;
  lastSuccessfulSyncAt: string | null;
  generator: "server_sync" | "cli_seed";
  portalUrls: {
    questionPapers: string;
    markingSchemes: string;
    academicSamplePapers: string[];
  };
  targetYears: number[];
  targetSubjects: SubjectId[];
  papers: PyqPaperRecord[];
  extractedQuestions: QuestionRecord[];
  inventory: OfficialPyqInventorySlot[];
  summary: {
    totalBoardPapers: number;
    mainBoardPapers: number;
    compartmentPapers: number;
    samplePapers: number;
    retrievedCount: number;
    textExtractedCount: number;
    requiresReviewCount: number;
    unavailableCount: number;
    extractedQuestionCount: number;
    officialVerifiedPapers: number;
    missingMainSlots: Array<{ subjectId: SubjectId; year: number }>;
    missingCompartmentSlots: Array<{ subjectId: SubjectId; year: number }>;
  };
  failures: string[];
}

export type ExamNoticeRelevance = "high" | "medium" | "low" | "general";
export type ExamNoticeVerificationStatus =
  | "official_verified"
  | "unverified_metadata"
  | "fetch_failed";

export interface ExamNoticeRecord {
  id: string;
  sourceId: string;
  title: string;
  url: string;
  summary: string;
  publishedDate: string | null;
  relevance: ExamNoticeRelevance;
  affectedSubjects: SubjectId[];
  verificationStatus: ExamNoticeVerificationStatus;
  sha256?: string;
  isRead: boolean;
  dismissed: boolean;
  fetchedAt: string;
}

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
    // Phase 4 stores (optional for backward compatibility with v1–v4 backups)
    studentProfile?: StudentProfileRecord | null;
    progressionPolicy?: AcademicProgressionPolicyRecord | null;
    academicProgressionHistory?: AcademicProgressionHistoryRecord[];
    exams?: ExamEventRecord[];
    chapterDependencies?: ChapterDependencyRecord[];
    prerequisiteUnlocks?: PrerequisiteUnlockRecord[];
    questions?: QuestionRecord[];
    questionAttempts?: QuestionAttemptRecord[];
    assessments?: AssessmentRecord[];
    assessmentResults?: AssessmentResultRecord[];
    mistakes?: MistakeRecord[];
    scheduleRecommendations?: ScheduleRecommendationRecord[];
    // Phase 4.1 Curriculum Intelligence stores (optional for v1–v5 compatibility)
    curriculumMeta?: CurriculumMetaRecord | null;
    curriculumSources?: SourceFetchState[];
    curriculumPendingUpdates?: CurriculumChangeItem[];
    curriculumUpdateHistory?: CurriculumUpdateHistoryRecord[];
    chapterIdMappings?: ChapterIdMappingRecord[];
    // P5 Amendment Availability stores (optional for v1–v6 compatibility)
    dailyAvailability?: DailyAvailabilityRecord[];
    weeklyAvailability?: WeeklyAvailabilityProfileRecord | null;
    // Phase 5.0 Examination Intelligence foundation stores (optional for v1–v7 compatibility)
    examBlueprints?: ExamBlueprintRecord[];
    examDrafts?: ExamDraftRecord[];
    pyqPapers?: PyqPaperRecord[];
    examNotices?: ExamNoticeRecord[];
  };
}
