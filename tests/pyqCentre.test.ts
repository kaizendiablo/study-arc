import { afterEach, describe, expect, it } from "vitest";
import {
  StudyArcDatabase,
  createPyqPaper,
  createPyqQuestion,
  deletePyqPaper,
  deletePyqQuestion,
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  saveAssessmentOutcome,
  saveQuestionsToBank,
  updatePyqPaper,
  updatePyqQuestion,
} from "../src/db/studyArcDb";
import {
  buildPyqOverviewStats,
  buildPyqPracticeSelection,
  classifyQuestionProvenance,
  extractPyqFilterOptions,
  filterPyqQuestions,
  hasReliableExplanation,
} from "../src/pyq/pyqRepository";
import {
  buildAssessmentRecord,
  gradeAssessmentSubmission,
} from "../src/questions/assessmentEngine";
import { loadPreferences } from "../src/utils/gamification";
import type { QuestionRecord } from "../src/types";
import { createInitializedTestDb, destroyTestDb } from "./helpers/testDb";

describe("P5.7 — Verified Previous Year Question Centre", () => {
  const createdDbs: StudyArcDatabase[] = [];

  afterEach(async () => {
    while (createdDbs.length > 0) {
      await destroyTestDb(createdDbs.pop()!);
    }
  });

  it("creates, edits, validates, and deletes PYQ paper records without auto-verification or cascading deletes", async () => {
    const testDb = await createInitializedTestDb();
    createdDbs.push(testDb);

    // Rejects invalid URLs and out-of-range years
    await expect(
      createPyqPaper(
        {
          subjectId: "physics",
          year: 1995,
          academicYear: "1994-95",
          paperSet: "Set-1",
          title: "Invalid year paper",
        },
        testDb
      )
    ).rejects.toThrow(/year/i);

    await expect(
      createPyqPaper(
        {
          subjectId: "physics",
          year: 2024,
          academicYear: "2023-24",
          paperSet: "Set-1",
          title: "Invalid URL paper",
          sourceUrl: "javascript:alert(1)",
        },
        testDb
      )
    ).rejects.toThrow(/https?:\/\//i);

    // Valid URLs alone must NEVER grant official_verified status
    const paper = await createPyqPaper(
      {
        subjectId: "physics",
        year: 2024,
        academicYear: "2023-24",
        paperSet: "Set-1",
        paperCode: "55/1/1",
        title: "CBSE Class 12 Physics 2024 Set-1",
        sourceUrl: "https://www.cbse.gov.in/cbsenew/question-paper.html",
        officialMarkingSchemeUrl: "https://www.cbse.gov.in/cbsenew/marking-scheme.html",
      },
      testDb
    );

    expect(paper.verificationStatus).toBe("user_entered");
    expect(paper.verifiedAt).toBeUndefined();
    expect(paper.totalMarks).toBeUndefined();
    expect(paper.durationMinutes).toBeUndefined();

    // Link a question to this paper
    const linkedQ = await createPyqQuestion(
      {
        pyqPaperId: paper.id,
        subjectId: "chemistry", // overridden by paper.subjectId
        chapterId: "physics-slot-1",
        chapterTitle: "Electrostatics",
        topic: "Gauss Law",
        category: "Long Answer",
        difficulty: "Board Level",
        marks: 5,
        prompt: "State Gauss's law and derive the field of a spherical shell.",
        correctAnswerText: "Phi = q/eps0; E = q / (4 pi eps0 r^2) outside, 0 inside.",
      },
      testDb
    );

    expect(linkedQ.subjectId).toBe("physics");
    expect(linkedQ.pyqPaperId).toBe(paper.id);
    expect(linkedQ.pyqYear).toBe(2024);
    expect(linkedQ.pyqSetLabel).toBe("Set-1");
    expect(linkedQ.pyqPaperCode).toBe("55/1/1");
    expect(linkedQ.marks).toBe(5);
    expect(linkedQ.verificationStatus).toBe("user_entered");
    // Blank optional guidance must NOT be fabricated
    expect(linkedQ.markingScheme).toEqual([]);
    expect(linkedQ.explanation).toBe("");
    expect(hasReliableExplanation(linkedQ)).toBe(false);

    // Editing paper preserves unverified status and clears verifiedAt even if it was set externally
    await testDb.pyqPapers.put({
      ...paper,
      verificationStatus: "official_verified",
      verifiedAt: "2026-01-01T00:00:00.000Z",
    });
    const edited = await updatePyqPaper(
      paper.id,
      {
        title: "CBSE Class 12 Physics 2024 Set-1 (Updated)",
        totalMarks: 70,
        durationMinutes: 180,
      },
      testDb
    );
    expect(edited.verificationStatus).toBe("user_entered");
    expect(edited.verifiedAt).toBeUndefined();
    expect(edited.totalMarks).toBe(70);
    expect(edited.durationMinutes).toBe(180);

    // Deleting a paper unlinks its question without deleting the question
    const delResult = await deletePyqPaper(paper.id, testDb);
    expect(delResult.unlinkedQuestions).toBe(1);
    expect(await testDb.pyqPapers.get(paper.id)).toBeUndefined();

    const stillThere = await testDb.questions.get(linkedQ.id);
    expect(stillThere).toBeDefined();
    expect(stillThere?.pyqPaperId).toBeUndefined();
    expect(stillThere?.pyqYear).toBe(2024);
  });

  it("enforces 4-tier provenance separation and quarantines AI-generated questions", async () => {
    const testDb = await createInitializedTestDb();
    createdDbs.push(testDb);

    const paper = await createPyqPaper(
      {
        subjectId: "chemistry",
        year: 2023,
        academicYear: "2022-23",
        paperSet: "Set-2",
        title: "CBSE Chemistry 2023 Set-2",
      },
      testDb
    );

    const aiQuestion: QuestionRecord = {
      id: "q-ai-pyq-test-1",
      subjectId: "chemistry",
      chapterId: "chemistry-slot-1",
      chapterTitle: "Solutions",
      topic: "Colligative Properties",
      category: "MCQ",
      difficulty: "Medium",
      marks: 1,
      prompt: "Which property depends on solute particle count?",
      options: ["Density", "Osmotic pressure", "Viscosity", "Refractive index"],
      correctOptionIndex: 1,
      correctAnswerText: "Osmotic pressure",
      markingScheme: ["1 mark for correct option"],
      explanation: "Osmotic pressure is colligative.",
      conceptTags: ["Colligative"],
      sourceType: "ai_generated",
      sourceNote: "Generated practice",
      bookmarked: false,
      createdAt: "2026-12-18T10:00:00.000Z",
      updatedAt: "2026-12-18T10:00:00.000Z",
    };

    const officialQuestion: QuestionRecord = {
      id: "q-official-pyq-1",
      subjectId: "chemistry",
      chapterId: "chemistry-slot-1",
      chapterTitle: "Solutions",
      topic: "Henry's Law",
      category: "Short Answer",
      difficulty: "Board Level",
      marks: 2,
      prompt: "State Henry's law and one application.",
      correctAnswerText: "p = KH * x; carbonated drinks or scuba diving.",
      markingScheme: ["1 mark statement", "1 mark application"],
      explanation: "Gas solubility is proportional to partial pressure.",
      conceptTags: ["Henry"],
      sourceType: "verified_pyq",
      sourceNote: "Official CBSE verified fixture",
      pyqYear: 2024,
      pyqYearLabel: "CBSE 2024 Set-1",
      pyqSetLabel: "Set-1",
      verificationStatus: "official_verified",
      verifiedAt: "2026-02-01T00:00:00.000Z",
      bookmarked: false,
      createdAt: "2026-12-18T11:00:00.000Z",
      updatedAt: "2026-12-18T11:00:00.000Z",
    };

    const manualQuestion: QuestionRecord = {
      id: "q-manual-practice-1",
      subjectId: "chemistry",
      chapterId: "chemistry-slot-1",
      chapterTitle: "Solutions",
      topic: "Molarity",
      category: "Numerical",
      difficulty: "Easy",
      marks: 2,
      prompt: "Calculate molarity of 0.5 mol NaCl in 250 mL solution.",
      correctAnswerText: "2 M",
      markingScheme: ["Formula", "Calculation"],
      explanation: "M = 0.5 / 0.25 = 2 M",
      conceptTags: ["Molarity"],
      sourceType: "manual_local",
      sourceNote: "Self-made drill",
      bookmarked: false,
      createdAt: "2026-12-18T12:00:00.000Z",
      updatedAt: "2026-12-18T12:00:00.000Z",
    };

    await saveQuestionsToBank([aiQuestion, manualQuestion], testDb);
    await testDb.questions.put(officialQuestion);

    const userPyq = await createPyqQuestion(
      {
        pyqPaperId: paper.id,
        subjectId: "chemistry",
        chapterId: "chemistry-slot-1",
        chapterTitle: "Solutions",
        topic: "Raoult's Law",
        category: "MCQ",
        difficulty: "Medium",
        marks: 1,
        prompt: "Ideal solutions obey Raoult's law over:",
        options: ["Low conc.", "High conc.", "Entire range", "None"],
        correctOptionIndex: 2,
        correctAnswerText: "Entire range",
      },
      testDb
    );

    // Hard-block promoting AI-generated questions to PYQs or linking them to papers
    await expect(
      updatePyqQuestion(
        aiQuestion.id,
        { pyqPaperId: paper.id, pyqYear: 2023 },
        testDb
      )
    ).rejects.toThrow(/AI-generated questions cannot be converted/i);

    // Editing a previously official_verified PYQ resets its status to user_entered
    const editedOfficial = await updatePyqQuestion(
      officialQuestion.id,
      { prompt: "State Henry's law and list two applications." },
      testDb
    );
    expect(editedOfficial.verificationStatus).toBe("user_entered");
    expect(editedOfficial.verifiedAt).toBeUndefined();

    // Restore official fixture in memory to verify 4-tier stats classification
    const allFour: QuestionRecord[] = [
      officialQuestion,
      userPyq,
      manualQuestion,
      aiQuestion,
    ];
    expect(allFour.map((q) => classifyQuestionProvenance(q))).toEqual([
      "official_verified_pyq",
      "user_entered_pyq",
      "manual_practice",
      "ai_generated",
    ]);

    const stats = buildPyqOverviewStats(allFour, [paper], ["chemistry", "physics"]);
    expect(stats.officialVerifiedPyqs).toBe(1);
    expect(stats.userEnteredPyqs).toBe(1);
    expect(stats.manualPracticeCount).toBe(1);
    expect(stats.aiGeneratedCount).toBe(1);
    expect(stats.totalPapers).toBe(1);
    expect(stats.officialVerifiedPapers).toBe(0);
    expect(stats.userEnteredPapers).toBe(1);
    expect(stats.availableYears).toEqual([2024, 2023]);

    // Practice selection MUST exclude AI-generated and manual_local items and sort official first
    const practiceSet = buildPyqPracticeSelection(
      allFour,
      [paper],
      { subjectId: "chemistry" },
      10
    );
    expect(practiceSet.map((q) => q.id)).toEqual([officialQuestion.id, userPyq.id]);
  });

  it("applies combined Question Browser filters without mutating inputs", () => {
    const questions: QuestionRecord[] = [
      {
        id: "q-1",
        subjectId: "physics",
        chapterId: "physics-slot-1",
        chapterTitle: "Electrostatics",
        topic: "Coulomb Law",
        category: "MCQ",
        difficulty: "Easy",
        marks: 1,
        prompt: "Force between two point charges varies as:",
        correctAnswerText: "1/r^2",
        markingScheme: [],
        explanation: "",
        conceptTags: ["electrostatics", "coulomb"],
        sourceType: "verified_pyq",
        sourceNote: "User entry",
        pyqYear: 2024,
        pyqSetLabel: "Set-1",
        pyqPaperId: "p-2024",
        verificationStatus: "user_entered",
        bookmarked: false,
        createdAt: "2026-12-18T10:00:00.000Z",
        updatedAt: "2026-12-18T10:00:00.000Z",
      },
      {
        id: "q-2",
        subjectId: "physics",
        chapterId: "physics-slot-1",
        chapterTitle: "Electrostatics",
        topic: "Capacitance",
        category: "Long Answer",
        difficulty: "Board Level",
        marks: 5,
        prompt: "Derive energy stored in a parallel plate capacitor.",
        correctAnswerText: "U = 1/2 C V^2",
        markingScheme: ["Derivation"],
        explanation: "Work done charging",
        conceptTags: ["capacitor"],
        sourceType: "verified_pyq",
        sourceNote: "Official fixture",
        pyqYear: 2023,
        pyqSetLabel: "Set-2",
        verificationStatus: "official_verified",
        bookmarked: false,
        createdAt: "2026-12-18T11:00:00.000Z",
        updatedAt: "2026-12-18T11:00:00.000Z",
      },
      {
        id: "q-3",
        subjectId: "physics",
        chapterId: "physics-slot-2",
        chapterTitle: "Current Electricity",
        topic: "Ohm Law",
        category: "MCQ",
        difficulty: "Easy",
        marks: 1,
        prompt: "Unit of resistivity is:",
        correctAnswerText: "ohm-m",
        markingScheme: [],
        explanation: "",
        conceptTags: ["ohm"],
        sourceType: "ai_generated",
        sourceNote: "AI",
        bookmarked: false,
        createdAt: "2026-12-18T12:00:00.000Z",
        updatedAt: "2026-12-18T12:00:00.000Z",
      },
    ];

    const snapshotBefore = JSON.stringify(questions);

    const exact = filterPyqQuestions(questions, {
      subjectId: "physics",
      chapterId: "physics-slot-1",
      year: 2024,
      paperSet: "Set-1",
      marks: 1,
      difficulty: "Easy",
      category: "MCQ",
      verificationFilter: "user_entered_pyq",
      searchQuery: "charges",
      paperId: "p-2024",
    });
    expect(exact.map((q) => q.id)).toEqual(["q-1"]);

    const pyqOnly = filterPyqQuestions(questions, {
      subjectId: "physics",
      verificationFilter: "pyq_only",
    });
    expect(pyqOnly.map((q) => q.id)).toEqual(["q-1", "q-2"]);

    const options = extractPyqFilterOptions(questions, []);
    expect(options.years).toEqual([2024, 2023]);
    expect(options.paperSets).toEqual(["Set-1", "Set-2"]);
    expect(options.marksValues).toEqual([1, 5]);

    // Verify original array & records were never mutated
    expect(JSON.stringify(questions)).toBe(snapshotBefore);
  });

  it("persists PYQ practice attempts with measured timing, independent retakes, and 0 XP", async () => {
    const testDb = await createInitializedTestDb();
    createdDbs.push(testDb);

    const q1 = await createPyqQuestion(
      {
        subjectId: "mathematics",
        chapterId: "mathematics-slot-1",
        chapterTitle: "Relations and Functions",
        topic: "Equivalence",
        category: "MCQ",
        difficulty: "Easy",
        marks: 1,
        prompt: "Which relation is reflexive, symmetric, and transitive?",
        options: ["Equivalence", "Bijective", "Inverse", "Null"],
        correctOptionIndex: 0,
        correctAnswerText: "Equivalence",
        pyqYear: 2024,
        pyqSetLabel: "Set-1",
      },
      testDb
    );

    const xpBefore = (await testDb.progress.get("main"))?.xp ?? 0;

    // Attempt 1 (wrong answer)
    const attempt1 = buildAssessmentRecord({
      title: "Maths PYQ Practice 2024",
      mode: "pyq_paper",
      subjectId: "mathematics",
      questions: [q1],
      attemptNumber: 1,
    });
    const graded1 = await gradeAssessmentSubmission({
      assessment: attempt1,
      questions: [q1],
      answers: { [q1.id]: { selectedOptionIndex: 2 } },
      durationSeconds: 34,
      perQuestionTimes: { [q1.id]: 34 },
    });
    const saved1 = await saveAssessmentOutcome(
      { assessment: attempt1, ...graded1 },
      testDb
    );
    expect(saved1.xpEligible).toBe(false);
    expect(saved1.xpAwarded).toBe(0);
    expect((await testDb.progress.get("main"))?.xp ?? 0).toBe(xpBefore);
    expect(graded1.attempts[0].timingSource).toBe("measured");
    expect(graded1.attempts[0].timeSpentSeconds).toBe(34);

    // Retake (correct answer)
    const attempt2 = buildAssessmentRecord({
      title: "Maths PYQ Practice 2024",
      mode: "pyq_paper",
      subjectId: "mathematics",
      questions: [q1],
      attemptNumber: 2,
      retakeOfAssessmentId: attempt1.id,
    });
    const graded2 = await gradeAssessmentSubmission({
      assessment: attempt2,
      questions: [q1],
      answers: { [q1.id]: { selectedOptionIndex: 0 } },
      durationSeconds: 18,
      perQuestionTimes: { [q1.id]: 18 },
    });
    const saved2 = await saveAssessmentOutcome(
      { assessment: attempt2, ...graded2 },
      testDb
    );
    expect(saved2.xpEligible).toBe(false);
    expect(saved2.xpAwarded).toBe(0);
    expect((await testDb.progress.get("main"))?.xp ?? 0).toBe(xpBefore);

    const results = await testDb.assessmentResults.toArray();
    expect(results).toHaveLength(2);
    expect(results.find((r) => r.assessmentId === attempt1.id)?.scorePercent).toBe(0);
    expect(results.find((r) => r.assessmentId === attempt2.id)?.scorePercent).toBe(100);
    expect(
      results.find((r) => r.assessmentId === attempt2.id)?.retakeOfAssessmentId
    ).toBe(attempt1.id);
    expect(
      results.find((r) => r.assessmentId === attempt2.id)?.countsForProgression
    ).toBe(false);
    expect(
      results.find((r) => r.assessmentId === attempt2.id)?.countsForReadiness
    ).toBe(true);

    // Deleting the question afterwards preserves historical results and attempts
    await deletePyqQuestion(q1.id, testDb);
    expect(await testDb.questions.get(q1.id)).toBeUndefined();
    expect(await testDb.assessmentResults.count()).toBe(2);
    expect(await testDb.questionAttempts.count()).toBe(2);
  });

  it("round-trips pyqPapers and linked PYQ questions through v8 backup and clears them on complete reset", async () => {
    const sourceDb = await createInitializedTestDb();
    const targetDb = await createInitializedTestDb();
    createdDbs.push(sourceDb, targetDb);

    const paper = await createPyqPaper(
      {
        subjectId: "computer_science",
        year: 2024,
        academicYear: "2023-24",
        paperSet: "Set-3",
        paperCode: "91/3/1",
        title: "CBSE Computer Science 2024 Set-3",
        totalMarks: 70,
        durationMinutes: 180,
      },
      sourceDb
    );

    const q = await createPyqQuestion(
      {
        pyqPaperId: paper.id,
        subjectId: "computer_science",
        chapterId: "computer_science-slot-1",
        chapterTitle: "Computational Thinking and Programming",
        topic: "Recursion",
        category: "Short Answer",
        difficulty: "Board Level",
        marks: 3,
        prompt: "Differentiate between local and global scope in Python.",
        correctAnswerText: "Local exists inside function; global exists across module.",
      },
      sourceDb
    );

    const exported = await exportBackupData(loadPreferences(), sourceDb);
    expect(exported.data.pyqPapers.some((p) => p.id === paper.id)).toBe(true);

    await importBackupData(exported, targetDb);
    const restoredPaper = await targetDb.pyqPapers.get(paper.id);
    const restoredQ = await targetDb.questions.get(q.id);
    expect(restoredPaper?.paperCode).toBe("91/3/1");
    expect(restoredPaper?.verificationStatus).toBe("user_entered");
    expect(restoredQ?.pyqPaperId).toBe(paper.id);
    expect(restoredQ?.marks).toBe(3);

    await resetDatabaseToCleanPlaceholders(targetDb);
    expect(await targetDb.pyqPapers.count()).toBe(0);
  });
});
