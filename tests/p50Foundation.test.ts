import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  createManualQuestion,
  enforceQuestionProvenance,
  exportBackupData,
  importBackupData,
  resolveAssessmentEligibility,
  saveAssessmentOutcome,
  saveQuestionsToBank,
} from "../src/db/studyArcDb";
import {
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../src/questions/assessmentEngine";
import {
  STARTER_LOCAL_QUESTIONS,
  filterQuestionsForForge,
} from "../src/questions/questionRepository";
import { loadPreferences } from "../src/utils/gamification";
import type { QuestionRecord } from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

describe("P5.0 Foundation — Quarantine, Marks, Chapter Filter, Timing & XP Separation", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("preserves PYQ marks, parses explicit year only, and prevents self-granting official_verified", async () => {
    const testDb = await createInitializedTestDb();
    createdDbs.push(testDb);

    const pyq5 = await createManualQuestion(
      {
        subjectId: "physics",
        chapterId: "physics-slot-1",
        chapterTitle: "Electrostatics",
        topic: "Gauss Law",
        category: "Long Answer",
        difficulty: "Board Level",
        marks: 5,
        prompt: "Derive electric field due to an infinitely long charged wire.",
        correctAnswerText: "E = lambda / (2 pi eps0 r)",
        markingScheme: ["Gaussian cylinder", "Flux integral", "Final expression"],
        explanation: "Use cylindrical symmetry",
        sourceType: "verified_pyq",
        pyqYearLabel: "CBSE 2024 Set-1",
        verificationStatus: "official_verified",
      },
      testDb
    );

    expect(pyq5.marks).toBe(5);
    expect(pyq5.sourceType).toBe("verified_pyq");
    expect(pyq5.pyqYear).toBe(2024);
    expect(pyq5.verificationStatus).toBe("user_entered");

    const pyqNoYear = await createManualQuestion(
      {
        subjectId: "physics",
        chapterId: "physics-slot-1",
        chapterTitle: "Electrostatics",
        topic: "Dipole",
        category: "Short Answer",
        difficulty: "Medium",
        marks: 3,
        prompt: "Define electric dipole moment.",
        correctAnswerText: "p = q * 2a",
        markingScheme: ["Definition", "SI unit"],
        explanation: "Vector from -q to +q",
        sourceType: "verified_pyq",
        pyqYearLabel: "School reference sheet",
      },
      testDb
    );

    expect(pyqNoYear.marks).toBe(3);
    expect(pyqNoYear.pyqYear).toBeUndefined();
  });

  it("never allows AI-generated questions to become verified PYQs via save, update, or backup import", async () => {
    const sourceDb = await createInitializedTestDb();
    const targetDb = await createInitializedTestDb();
    createdDbs.push(sourceDb, targetDb);

    const aiQuestion: QuestionRecord = {
      id: "q-ai-quarantine-1",
      subjectId: "chemistry",
      chapterId: "chemistry-slot-1",
      chapterTitle: "Solutions",
      topic: "Raoult's Law",
      category: "MCQ",
      difficulty: "Medium",
      marks: 1,
      prompt: "Which shows positive deviation?",
      options: ["A", "B", "C", "D"],
      correctOptionIndex: 0,
      correctAnswerText: "A",
      markingScheme: ["Point"],
      explanation: "Explanation",
      conceptTags: ["Raoult"],
      sourceType: "ai_generated",
      sourceNote: "AI practice",
      pyqYearLabel: "CBSE 2024 Set-2",
      pyqYear: 2024,
      verificationStatus: "official_verified",
      bookmarked: false,
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
    };

    await saveQuestionsToBank([aiQuestion], sourceDb);
    const saved = await sourceDb.questions.get("q-ai-quarantine-1");
    expect(saved?.sourceType).toBe("ai_generated");
    expect(saved?.pyqYearLabel).toBeUndefined();
    expect(saved?.pyqYear).toBeUndefined();
    expect(saved?.verificationStatus).toBeUndefined();

    // Attempt to overwrite existing AI question ID as verified_pyq
    await saveQuestionsToBank(
      [
        {
          ...aiQuestion,
          sourceType: "verified_pyq",
          pyqYearLabel: "CBSE 2023 Set-1",
          pyqYear: 2023,
          verificationStatus: "official_verified",
        },
      ],
      sourceDb
    );
    const reRead = await sourceDb.questions.get("q-ai-quarantine-1");
    expect(reRead?.sourceType).toBe("ai_generated");
    expect(reRead?.pyqYear).toBeUndefined();
    expect(reRead?.verificationStatus).toBeUndefined();

    // Also confirm backup import strips tampered AI-question PYQ provenance
    const exported = await exportBackupData(loadPreferences(), sourceDb);
    exported.data.questions = [
      {
        ...aiQuestion,
        sourceType: "ai_generated",
        pyqYearLabel: "CBSE 2022 Set-3",
        pyqYear: 2022,
        verificationStatus: "official_verified",
      },
    ];
    await importBackupData(exported, targetDb);
    const imported = await targetDb.questions.get("q-ai-quarantine-1");
    expect(imported?.sourceType).toBe("ai_generated");
    expect(imported?.pyqYearLabel).toBeUndefined();
    expect(imported?.verificationStatus).toBeUndefined();

    expect(enforceQuestionProvenance(aiQuestion).sourceType).toBe("ai_generated");
  });

  it("filters QuestionForge questions strictly by active chapter when chapterId is supplied", () => {
    const physicsQuestions = STARTER_LOCAL_QUESTIONS.filter(
      (q) => q.subjectId === "physics"
    );
    const ch1Only = filterQuestionsForForge({
      questions: physicsQuestions,
      subjectId: "physics",
      chapterId: "physics-slot-1",
    });
    expect(ch1Only.length).toBeGreaterThan(0);
    expect(ch1Only.every((q) => q.chapterId === "physics-slot-1")).toBe(true);

    const missingChapter = filterQuestionsForForge({
      questions: physicsQuestions,
      subjectId: "physics",
      chapterId: "non-existent-chapter",
    });
    expect(missingChapter).toHaveLength(0);

    const bookmarkedCh1 = filterQuestionsForForge({
      questions: physicsQuestions.map((q, i) => ({ ...q, bookmarked: i === 0 })),
      subjectId: "physics",
      chapterId: "physics-slot-1",
      bookmarkedOnly: true,
    });
    expect(bookmarkedCh1).toHaveLength(1);
    expect(bookmarkedCh1[0].id).toBe(physicsQuestions[0].id);
  });

  it("preserves genuine per-question timing and records uniform fallback explicitly", async () => {
    const [q1, q2] = STARTER_LOCAL_QUESTIONS.filter(
      (q) => q.subjectId === "physics"
    );
    const assessment = buildAssessmentRecord({
      title: "Timing Test",
      mode: "chapter_practice",
      subjectId: "physics",
      chapterId: "physics-slot-1",
      questions: [q1, q2],
    });

    const measured = await gradeAssessmentSubmission({
      assessment,
      questions: [q1, q2],
      answers: {
        [q1.id]: { selectedOptionIndex: q1.correctOptionIndex },
        [q2.id]: { selectedOptionIndex: q2.correctOptionIndex },
      },
      durationSeconds: 120,
      perQuestionTimes: { [q1.id]: 12, [q2.id]: 87 },
    });

    expect(measured.attempts[0].timeSpentSeconds).toBe(12);
    expect(measured.attempts[0].timingSource).toBe("measured");
    expect(measured.attempts[1].timeSpentSeconds).toBe(87);
    expect(measured.attempts[1].timingSource).toBe("measured");
    expect(measured.result.evaluationModeBreakdown).toEqual({
      deterministic: 2,
      ai_assisted: 0,
      rubric_fallback: 0,
    });

    const uniform = await gradeAssessmentSubmission({
      assessment,
      questions: [q1, q2],
      answers: {
        [q1.id]: { selectedOptionIndex: q1.correctOptionIndex },
        [q2.id]: { selectedOptionIndex: q2.correctOptionIndex },
      },
      durationSeconds: 100,
    });
    expect(uniform.attempts[0].timeSpentSeconds).toBe(50);
    expect(uniform.attempts[0].timingSource).toBe("estimated_uniform");
    expect(uniform.attempts[1].timingSource).toBe("estimated_uniform");
  });

  it("preserves independent retake history while blocking duplicate XP and decoupling exam modes", async () => {
    const testDb = await createInitializedTestDb();
    createdDbs.push(testDb);
    const [q1, q2] = STARTER_LOCAL_QUESTIONS.filter(
      (q) => q.subjectId === "physics"
    );

    // 1. Initial practice attempt earns XP
    const first = buildAssessmentRecord({
      title: "Electrostatics Drill",
      mode: "chapter_practice",
      subjectId: "physics",
      chapterId: "physics-slot-1",
      questions: [q1, q2],
      attemptNumber: 1,
    });
    const firstGraded = await gradeAssessmentSubmission({
      assessment: first,
      questions: [q1, q2],
      answers: {
        [q1.id]: { selectedOptionIndex: q1.correctOptionIndex },
        [q2.id]: { selectedOptionIndex: 0 },
      },
      durationSeconds: 90,
      perQuestionTimes: { [q1.id]: 30, [q2.id]: 60 },
    });
    const firstSaved = await saveAssessmentOutcome(
      { assessment: first, ...firstGraded },
      testDb
    );
    expect(firstSaved.xpEligible).toBe(true);
    expect(firstSaved.xpAwarded).toBeGreaterThan(0);

    const xpAfterFirst = (await testDb.progress.get("main"))?.xp ?? 0;

    // 2. Re-saving the exact same assessment ID awards 0 duplicate XP
    const duplicateSave = await saveAssessmentOutcome(
      { assessment: first, ...firstGraded },
      testDb
    );
    expect(duplicateSave.xpAwarded).toBe(0);
    expect(duplicateSave.xpEligible).toBe(false);
    expect((await testDb.progress.get("main"))?.xp).toBe(xpAfterFirst);

    // 3. Retake stores independent history/attempts/results with 0 duplicate XP
    const retake = buildAssessmentRecord({
      title: "Electrostatics Drill",
      mode: "chapter_practice",
      subjectId: "physics",
      chapterId: "physics-slot-1",
      questions: [q1, q2],
      attemptNumber: 2,
      retakeOfAssessmentId: first.id,
    });
    const retakeGraded = await gradeAssessmentSubmission({
      assessment: retake,
      questions: [q1, q2],
      answers: {
        [q1.id]: { selectedOptionIndex: q1.correctOptionIndex },
        [q2.id]: { selectedOptionIndex: q2.correctOptionIndex },
      },
      durationSeconds: 70,
      perQuestionTimes: { [q1.id]: 25, [q2.id]: 45 },
    });
    const retakeSaved = await saveAssessmentOutcome(
      { assessment: retake, ...retakeGraded },
      testDb
    );
    expect(retakeSaved.xpEligible).toBe(false);
    expect(retakeSaved.xpAwarded).toBe(0);
    expect(retakeSaved.xpReason).toBe("retake_no_duplicate_xp");
    expect((await testDb.progress.get("main"))?.xp).toBe(xpAfterFirst);

    const allResults = await testDb.assessmentResults.toArray();
    expect(allResults).toHaveLength(2);
    const firstResult = allResults.find((r) => r.assessmentId === first.id);
    const retakeResult = allResults.find((r) => r.assessmentId === retake.id);
    expect(firstResult?.scorePercent).toBe(50);
    expect(retakeResult?.scorePercent).toBe(100);
    expect(retakeResult?.retakeOfAssessmentId).toBe(first.id);
    expect(retakeResult?.attemptNumber).toBe(2);

    // 4. Exam-only mode defaults to decoupled from XP & progression, enabled for readiness
    const mockDecision = resolveAssessmentEligibility({ mode: "board_mock" });
    expect(mockDecision.xpEligible).toBe(false);
    expect(mockDecision.countsForProgression).toBe(false);
    expect(mockDecision.countsForReadiness).toBe(true);

    const mockAssessment = buildAssessmentRecord({
      title: "Board Mock Physics",
      mode: "board_mock",
      subjectId: "physics",
      questions: [q1, q2],
    });
    const mockGraded = await gradeAssessmentSubmission({
      assessment: mockAssessment,
      questions: [q1, q2],
      answers: {
        [q1.id]: { selectedOptionIndex: q1.correctOptionIndex },
        [q2.id]: { selectedOptionIndex: q2.correctOptionIndex },
      },
      durationSeconds: 60,
    });
    const mockSaved = await saveAssessmentOutcome(
      { assessment: mockAssessment, ...mockGraded },
      testDb
    );
    expect(mockSaved.xpEligible).toBe(false);
    expect(mockSaved.xpAwarded).toBe(0);
    expect((await testDb.progress.get("main"))?.xp).toBe(xpAfterFirst);
    const storedMockResult = (await testDb.assessmentResults.toArray()).find(
      (r) => r.assessmentId === mockAssessment.id
    );
    expect(storedMockResult?.countsForProgression).toBe(false);
    expect(storedMockResult?.countsForReadiness).toBe(true);
  });
});
