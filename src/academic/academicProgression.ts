import type {
  AcademicLevelNumber,
  AcademicLevelRequirementRule,
  AcademicLevelTitle,
  AcademicProgressionPolicyRecord,
  AssessmentResultRecord,
  ChapterRecord,
  PrerequisiteUnlockRecord,
  StudentProfileRecord,
  SubjectId,
  SubjectRecord,
} from "../types";
import { ACADEMIC_YEAR, SUBJECTS } from "../data/curriculum";

export const ACADEMIC_LEVEL_TITLES: Record<AcademicLevelNumber, AcademicLevelTitle> = {
  1: "INITIATE",
  2: "APPRENTICE",
  3: "SPECIALIST",
  4: "ELITE",
  5: "MASTER",
};

export const DEFAULT_PROGRESSION_LEVELS: AcademicLevelRequirementRule[] = [
  {
    level: 1,
    title: "INITIATE",
    subtitle: "Foundation Calibrating",
    minSyllabusCompletionPercent: 0,
    minDemonstratedMasteryPercent: 0,
    minSubjectCoverageCount: 0,
    minEvidenceChapters: 0,
    requiredPrerequisitePasses: 0,
    requiresLevelAssessment: false,
    levelAssessmentPassPercent: 0,
    description:
      "Starting tier for all students. Verify your CBSE chapters and begin recording genuine study & practice evidence.",
  },
  {
    level: 2,
    title: "APPRENTICE",
    subtitle: "Evidence-Backed Momentum",
    minSyllabusCompletionPercent: 20,
    minDemonstratedMasteryPercent: 55,
    minSubjectCoverageCount: 2,
    minEvidenceChapters: 2,
    requiredPrerequisitePasses: 0,
    requiresLevelAssessment: false,
    levelAssessmentPassPercent: 60,
    description:
      "Requires active progress across at least 2 subjects alongside demonstrated question mastery on >= 2 chapters.",
  },
  {
    level: 3,
    title: "SPECIALIST",
    subtitle: "Cross-Subject Competence",
    minSyllabusCompletionPercent: 45,
    minDemonstratedMasteryPercent: 68,
    minSubjectCoverageCount: 4,
    minEvidenceChapters: 5,
    requiredPrerequisitePasses: 1,
    requiresLevelAssessment: true,
    levelAssessmentPassPercent: 65,
    description:
      "Requires broad syllabus progress, solid demonstrated mastery, prerequisite readiness, and passing the Specialist Level Assessment.",
  },
  {
    level: 4,
    title: "ELITE",
    subtitle: "Board Command Tier",
    minSyllabusCompletionPercent: 70,
    minDemonstratedMasteryPercent: 78,
    minSubjectCoverageCount: 6,
    minEvidenceChapters: 9,
    requiredPrerequisitePasses: 2,
    requiresLevelAssessment: true,
    levelAssessmentPassPercent: 75,
    description:
      "Requires coverage across all 6 configured subjects, high multi-chapter mastery, and passing the Elite Level Assessment.",
  },
  {
    level: 5,
    title: "MASTER",
    subtitle: "Full Syllabus & Mastery",
    minSyllabusCompletionPercent: 90,
    minDemonstratedMasteryPercent: 85,
    minSubjectCoverageCount: 6,
    minEvidenceChapters: 12,
    requiredPrerequisitePasses: 3,
    requiresLevelAssessment: true,
    levelAssessmentPassPercent: 82,
    description:
      "Top hybrid academic standing requiring near-complete syllabus mastery, verified assessments, and sustained accuracy.",
  },
];

export function createDefaultProgressionPolicy(): AcademicProgressionPolicyRecord {
  return {
    id: "default",
    version: 1,
    updatedAt: new Date().toISOString(),
    levels: DEFAULT_PROGRESSION_LEVELS.map((l) => ({ ...l })),
  };
}

export function createDefaultStudentProfile(
  dailyAvailableMinutes = 120
): StudentProfileRecord {
  const now = new Date().toISOString();
  return {
    id: "main",
    name: "Class 12 Scholar",
    avatarId: "crest-sky",
    classLevel: "Class 12",
    board: "CBSE",
    academicYear: ACADEMIC_YEAR,
    configuredSubjects: SUBJECTS.map((s) => s.id),
    preferredSubjects: ["physics", "mathematics", "computer_science"],
    dailyAvailableMinutes,
    targetExamGoal: "CBSE Board Readiness",
    createdAt: now,
    updatedAt: now,
  };
}

export interface RequirementCheckItem {
  id: string;
  label: string;
  currentValueLabel: string;
  targetValueLabel: string;
  fulfilled: boolean;
  category: "syllabus" | "mastery" | "coverage" | "prerequisite" | "assessment";
}

export interface SubjectProgressionContribution {
  subjectId: SubjectId;
  subjectName: string;
  syllabusCompletionPercent: number;
  demonstratedMasteryPercent: number | null;
  evidenceChapterCount: number;
  qualifiesForCoverage: boolean;
}

export interface AcademicProgressionReport {
  currentLevel: AcademicLevelNumber;
  currentRule: AcademicLevelRequirementRule;
  nextLevel: AcademicLevelNumber | null;
  nextRule: AcademicLevelRequirementRule | null;
  syllabusCompletionPercent: number;
  demonstratedMasteryPercent: number | null;
  evidenceChapterCount: number;
  coveredSubjectsCount: number;
  prerequisitePassCount: number;
  passedLevelAssessments: AcademicLevelNumber[];
  levelAssessmentResults: AssessmentResultRecord[];
  requirementsChecklist: RequirementCheckItem[];
  fulfilledRequirements: RequirementCheckItem[];
  remainingRequirements: RequirementCheckItem[];
  progressTowardNextPercent: number;
  subjectContributions: SubjectProgressionContribution[];
  blockedReason: string | null;
  policyVersion: number;
}

export interface ChapterEvidenceSummary {
  chapterId: string;
  subjectId: SubjectId;
  masteryScore: number | null;
  hasSufficientEvidence: boolean;
  attemptCount: number;
}

export function evaluateAcademicProgression(params: {
  policy: AcademicProgressionPolicyRecord;
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  chapterEvidence: ChapterEvidenceSummary[];
  unlocks: PrerequisiteUnlockRecord[];
  assessmentResults: AssessmentResultRecord[];
}): AcademicProgressionReport {
  const levels = [...(params.policy?.levels ?? DEFAULT_PROGRESSION_LEVELS)].sort(
    (a, b) => a.level - b.level
  );

  // Syllabus completion only treats non-placeholder chapters or chapters with verified progress cleanly,
  // and computes real average progress across configured chapters.
  const totalChapters = params.chapters.length;
  const syllabusCompletionPercent =
    totalChapters > 0
      ? Math.round(
          params.chapters.reduce(
            (sum, ch) => sum + Math.max(0, Math.min(100, Math.round(ch.progressPercent))),
            0
          ) / totalChapters
        )
      : 0;

  // Demonstrated mastery comes ONLY from chapters with sufficient actual evidence (questions/diagnostics/assessments)
  const evidenceMap = new Map(params.chapterEvidence.map((e) => [e.chapterId, e]));
  const evidencedChapters = params.chapterEvidence.filter(
    (e) => e.hasSufficientEvidence && e.masteryScore !== null
  );
  const evidenceChapterCount = evidencedChapters.length;
  const demonstratedMasteryPercent =
    evidenceChapterCount > 0
      ? Math.round(
          evidencedChapters.reduce((sum, e) => sum + (e.masteryScore ?? 0), 0) /
            evidenceChapterCount
        )
      : null;

  // Subject-wise contribution
  const activeSubjects = params.subjects.length > 0 ? params.subjects : SUBJECTS;
  const subjectContributions: SubjectProgressionContribution[] = activeSubjects.map(
    (subj) => {
      const chs = params.chapters.filter((c) => c.subjectId === subj.id);
      const subjComp =
        chs.length > 0
          ? Math.round(
              chs.reduce((sum, c) => sum + Math.max(0, Math.min(100, c.progressPercent)), 0) /
                chs.length
            )
          : 0;
      const subjEv = chs
        .map((c) => evidenceMap.get(c.id))
        .filter((e): e is ChapterEvidenceSummary => Boolean(e && e.hasSufficientEvidence && e.masteryScore !== null));
      const subjMastery =
        subjEv.length > 0
          ? Math.round(subjEv.reduce((sum, e) => sum + (e.masteryScore ?? 0), 0) / subjEv.length)
          : null;
      // Coverage requires BOTH syllabus progress > 0 AND real mastery evidence >= 50% (cannot game by status clicks)
      const qualifiesForCoverage =
        subjComp >= 15 && subjEv.length >= 1 && (subjMastery ?? 0) >= 50;

      return {
        subjectId: subj.id,
        subjectName: subj.name,
        syllabusCompletionPercent: subjComp,
        demonstratedMasteryPercent: subjMastery,
        evidenceChapterCount: subjEv.length,
        qualifiesForCoverage,
      };
    }
  );

  const coveredSubjectsCount = subjectContributions.filter(
    (s) => s.qualifiesForCoverage
  ).length;

  // Prerequisite passes: genuine diagnostic passes or prerequisite mastery unlocks (manual overrides do NOT count as prerequisite mastery passes)
  const prerequisitePassCount = new Set(
    params.unlocks
      .filter((u) => u.method === "diagnostic" || u.method === "prerequisite_mastered")
      .map((u) => `${u.chapterId}::${u.prerequisiteChapterId}`)
  ).size;

  const levelAssessmentResults = params.assessmentResults
    .filter((r) => r.mode === "level_assessment")
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));

  const passedLevelAssessments = Array.from(
    new Set(
      levelAssessmentResults
        .filter((r) => r.passed && r.targetLevel)
        .map((r) => r.targetLevel as AcademicLevelNumber)
    )
  ).sort((a, b) => a - b);

  const buildChecklistForRule = (
    rule: AcademicLevelRequirementRule
  ): RequirementCheckItem[] => {
    const masteryVal = demonstratedMasteryPercent ?? 0;
    const masteryKnown = demonstratedMasteryPercent !== null;

    const items: RequirementCheckItem[] = [
      {
        id: `lv${rule.level}-syllabus`,
        label: "Syllabus completion",
        currentValueLabel: `${syllabusCompletionPercent}%`,
        targetValueLabel: `>= ${rule.minSyllabusCompletionPercent}%`,
        fulfilled: syllabusCompletionPercent >= rule.minSyllabusCompletionPercent,
        category: "syllabus",
      },
      {
        id: `lv${rule.level}-mastery`,
        label: "Demonstrated mastery (evidence-based)",
        currentValueLabel: masteryKnown ? `${masteryVal}%` : "Not enough data",
        targetValueLabel: `>= ${rule.minDemonstratedMasteryPercent}%`,
        fulfilled:
          rule.minDemonstratedMasteryPercent === 0 ||
          (masteryKnown && masteryVal >= rule.minDemonstratedMasteryPercent),
        category: "mastery",
      },
      {
        id: `lv${rule.level}-evidence-ch`,
        label: "Chapters with sufficient practice evidence",
        currentValueLabel: `${evidenceChapterCount} ch`,
        targetValueLabel: `>= ${rule.minEvidenceChapters} ch`,
        fulfilled: evidenceChapterCount >= rule.minEvidenceChapters,
        category: "mastery",
      },
      {
        id: `lv${rule.level}-coverage`,
        label: "Verified multi-subject coverage (progress + mastery)",
        currentValueLabel: `${coveredSubjectsCount} subjects`,
        targetValueLabel: `>= ${rule.minSubjectCoverageCount} subjects`,
        fulfilled: coveredSubjectsCount >= rule.minSubjectCoverageCount,
        category: "coverage",
      },
    ];

    if (rule.requiredPrerequisitePasses > 0) {
      items.push({
        id: `lv${rule.level}-prereq`,
        label: "Prerequisite diagnostics or prerequisite masteries",
        currentValueLabel: `${prerequisitePassCount}`,
        targetValueLabel: `>= ${rule.requiredPrerequisitePasses}`,
        fulfilled: prerequisitePassCount >= rule.requiredPrerequisitePasses,
        category: "prerequisite",
      });
    }

    if (rule.requiresLevelAssessment) {
      const bestForLevel = levelAssessmentResults
        .filter((r) => r.targetLevel === rule.level)
        .reduce((best, r) => Math.max(best, r.scorePercent), 0);
      const passedThisLevel = levelAssessmentResults.some(
        (r) =>
          r.targetLevel === rule.level &&
          r.passed &&
          r.scorePercent >= rule.levelAssessmentPassPercent
      );
      items.push({
        id: `lv${rule.level}-assessment`,
        label: `Level ${rule.level} (${rule.title}) Assessment`,
        currentValueLabel:
          levelAssessmentResults.some((r) => r.targetLevel === rule.level)
            ? `${bestForLevel}%`
            : "Not attempted",
        targetValueLabel: `>= ${rule.levelAssessmentPassPercent}%`,
        fulfilled: passedThisLevel,
        category: "assessment",
      });
    }

    return items;
  };

  // Sequential hybrid level qualification: can only reach Level N if Level N-1 is also qualified
  let highestQualified: AcademicLevelRequirementRule = levels[0];
  for (const rule of levels) {
    if (rule.level === 1) {
      highestQualified = rule;
      continue;
    }
    const checks = buildChecklistForRule(rule);
    if (checks.every((c) => c.fulfilled)) {
      highestQualified = rule;
    } else {
      break;
    }
  }

  const nextRule =
    levels.find((l) => l.level === highestQualified.level + 1) ?? null;
  const targetChecklist = nextRule
    ? buildChecklistForRule(nextRule)
    : buildChecklistForRule(highestQualified);

  const fulfilledRequirements = targetChecklist.filter((c) => c.fulfilled);
  const remainingRequirements = targetChecklist.filter((c) => !c.fulfilled);
  const progressTowardNextPercent = nextRule
    ? Math.round((fulfilledRequirements.length / Math.max(1, targetChecklist.length)) * 100)
    : 100;

  let blockedReason: string | null = null;
  if (
    nextRule &&
    syllabusCompletionPercent >= nextRule.minSyllabusCompletionPercent &&
    (demonstratedMasteryPercent === null ||
      demonstratedMasteryPercent < nextRule.minDemonstratedMasteryPercent ||
      evidenceChapterCount < nextRule.minEvidenceChapters)
  ) {
    blockedReason =
      "Syllabus progress meets the completion threshold, but demonstrated mastery evidence from Question Forge or assessments is still required. Completing chapter checkboxes alone will not advance your academic level.";
  } else if (remainingRequirements.length > 0 && nextRule) {
    blockedReason = `${remainingRequirements.length} requirement${remainingRequirements.length === 1 ? "" : "s"} remaining for Level ${nextRule.level} (${nextRule.title}).`;
  }

  return {
    currentLevel: highestQualified.level,
    currentRule: highestQualified,
    nextLevel: nextRule ? nextRule.level : null,
    nextRule,
    syllabusCompletionPercent,
    demonstratedMasteryPercent,
    evidenceChapterCount,
    coveredSubjectsCount,
    prerequisitePassCount,
    passedLevelAssessments,
    levelAssessmentResults,
    requirementsChecklist: targetChecklist,
    fulfilledRequirements,
    remainingRequirements,
    progressTowardNextPercent,
    subjectContributions,
    blockedReason,
    policyVersion: params.policy?.version ?? 1,
  };
}
