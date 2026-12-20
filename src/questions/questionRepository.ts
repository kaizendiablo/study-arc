import type {
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectId,
} from "../types";

export const ALL_QUESTION_CATEGORIES: QuestionCategory[] = [
  "MCQ",
  "Assertion and Reason",
  "Very Short Answer",
  "Short Answer",
  "Long Answer",
  "Case-Based",
  "Numerical Problem",
  "Derivation",
  "Application-Based",
  "Programming",
  "Subject-Specific",
];

export const ALL_QUESTION_DIFFICULTIES: QuestionDifficulty[] = [
  "Easy",
  "Medium",
  "Hard",
  "Board Level",
];

/**
 * Local offline fallback practice items across all 6 configured subjects.
 * Explicitly labelled as local practice items (`sourceType: "manual_local"`).
 * Never claims official CBSE PYQ provenance or fabricated exam years.
 */
export const STARTER_LOCAL_QUESTIONS: QuestionRecord[] = [
  {
    id: "loc-phy-1",
    subjectId: "physics",
    chapterId: "physics-slot-1",
    chapterTitle: "Electrostatics & Electric Field Foundations",
    topic: "Gauss's Law & Electric Flux",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt:
      "A point charge +q is placed at the centre of a spherical Gaussian surface of radius R. If the radius is doubled to 2R, the net electric flux through the surface:",
    options: [
      "Becomes four times",
      "Remains unchanged",
      "Becomes half",
      "Drops to zero",
    ],
    correctOptionIndex: 1,
    correctAnswerText: "Remains unchanged",
    markingScheme: ["Electric flux depends only on enclosed charge q_enc / epsilon_0."],
    explanation:
      "By Gauss's law, net flux = q_enclosed / epsilon_0, which is independent of the Gaussian surface radius.",
    conceptTags: ["Gauss Law", "Electric Flux"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-phy-2",
    subjectId: "physics",
    chapterId: "physics-slot-1",
    chapterTitle: "Electrostatics & Current Electricity",
    topic: "Drift Velocity & Ohm's Law",
    category: "Assertion and Reason",
    difficulty: "Medium",
    marks: 1,
    prompt:
      "Assertion (A): Drift velocity of electrons in a metallic conductor decreases when temperature rises.\nReason (R): Relaxation time between collisions increases with rise in temperature.",
    options: [
      "Both A and R are true and R is the correct explanation of A",
      "Both A and R are true but R is not the correct explanation of A",
      "A is true but R is false",
      "A is false but R is true",
    ],
    correctOptionIndex: 2,
    correctAnswerText: "A is true but R is false",
    markingScheme: [
      "Higher temperature increases thermal agitation, reducing relaxation time tau.",
      "Since v_d = eE*tau/m, drift velocity decreases.",
    ],
    explanation:
      "As temperature increases, collision frequency increases so relaxation time tau decreases, lowering drift velocity.",
    conceptTags: ["Drift Velocity", "Relaxation Time"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-phy-3",
    subjectId: "physics",
    chapterId: "physics-slot-2",
    chapterTitle: "Magnetism & Electromagnetic Induction",
    topic: "Lorentz Force",
    category: "Numerical Problem",
    difficulty: "Board Level",
    marks: 3,
    prompt:
      "An electron moves with velocity 2 x 10^6 m/s perpendicular to a uniform magnetic field of 0.1 T. Calculate the magnitude of the magnetic force acting on the electron (e = 1.6 x 10^-19 C) and state the shape of its path.",
    correctAnswerText:
      "F = qvB sin(90) = (1.6 x 10^-19)(2 x 10^6)(0.1) = 3.2 x 10^-14 N; Circular path.",
    markingScheme: [
      "Formula F = qvB sin(theta)",
      "Substitution & value 3.2 x 10^-14 N",
      "Circular trajectory perpendicular to B",
    ],
    explanation:
      "Since velocity is perpendicular to B, F = qvB acts purely radially as centripetal force, yielding a circular path.",
    conceptTags: ["Lorentz Force", "Magnetic Field"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-chem-1",
    subjectId: "chemistry",
    chapterId: "chemistry-slot-1",
    chapterTitle: "Solutions & Electrochemistry",
    topic: "Raoult's Law & Azeotropes",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt:
      "A binary liquid mixture showing negative deviation from Raoult's law forms:",
    options: [
      "Minimum boiling azeotrope",
      "Maximum boiling azeotrope",
      "No azeotrope at any composition",
      "An ideal solution with delta H_mix = 0",
    ],
    correctOptionIndex: 1,
    correctAnswerText: "Maximum boiling azeotrope",
    markingScheme: ["Negative deviation lowers vapour pressure -> higher boiling point."],
    explanation:
      "Stronger A-B intermolecular attractions reduce escaping tendency, lowering vapour pressure and creating a maximum boiling azeotrope.",
    conceptTags: ["Raoult Law", "Azeotropes"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-chem-2",
    subjectId: "chemistry",
    chapterId: "chemistry-slot-2",
    chapterTitle: "Electrochemistry & Kinetics",
    topic: "Nernst Equation",
    category: "Short Answer",
    difficulty: "Medium",
    marks: 2,
    prompt:
      "Write the Nernst equation for a Daniel cell at 298 K and state how E_cell changes when [Zn2+] increases while [Cu2+] stays constant.",
    correctAnswerText:
      "E_cell = E0_cell - (0.0591 / 2) log([Zn2+]/[Cu2+]). Increasing [Zn2+] increases the log term, so E_cell decreases.",
    markingScheme: [
      "Nernst expression with n = 2 and log([Zn2+]/[Cu2+])",
      "Correct direction: E_cell decreases as [Zn2+] rises",
    ],
    explanation:
      "Increasing product ion [Zn2+] shifts equilibrium backward by Le Chatelier principle, lowering cell EMF.",
    conceptTags: ["Nernst Equation", "Cell EMF"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-math-1",
    subjectId: "mathematics",
    chapterId: "mathematics-slot-1",
    chapterTitle: "Calculus & Differentiability",
    topic: "Continuity & Differentiability",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt: "At x = 2, the function f(x) = |x - 2| is:",
    options: [
      "Both continuous and differentiable",
      "Continuous but not differentiable",
      "Differentiable but not continuous",
      "Neither continuous nor differentiable",
    ],
    correctOptionIndex: 1,
    correctAnswerText: "Continuous but not differentiable",
    markingScheme: ["LHL = RHL = f(2) = 0; LHD = -1 != RHD = +1."],
    explanation:
      "|x - 2| is continuous everywhere, but has a sharp corner at x = 2 where left-hand derivative (-1) != right-hand derivative (+1).",
    conceptTags: ["Continuity", "Differentiability"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-math-2",
    subjectId: "mathematics",
    chapterId: "mathematics-slot-2",
    chapterTitle: "Integrals & Differential Equations",
    topic: "Definite Integral Properties",
    category: "Short Answer",
    difficulty: "Board Level",
    marks: 3,
    prompt:
      "Evaluate integral from 0 to pi/2 of sin^2(x) / (sin^2(x) + cos^2(x)) dx using King's property, and show each step.",
    correctAnswerText:
      "Using I = int_0^(pi/2) f(pi/2 - x) dx, adding 2I = int_0^(pi/2) 1 dx = pi/2, hence I = pi/4.",
    markingScheme: [
      "Note denominator sin^2(x)+cos^2(x)=1 or apply f(a-x)",
      "Compute I = pi/4 cleanly",
    ],
    explanation:
      "Applying f(pi/2 - x) swaps sin^2(x) and cos^2(x), and adding the two forms gives 2I = pi/2 -> I = pi/4.",
    conceptTags: ["Definite Integrals", "King Property"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-cs-1",
    subjectId: "computer_science",
    chapterId: "computer_science-slot-1",
    chapterTitle: "Python Functions, Files & Data Structures",
    topic: "Stack Operations",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt:
      "Which pair of operations accurately models adding and removing elements from the top of a Stack implemented via a Python list S?",
    options: [
      "S.insert(0, item) and S.pop(0)",
      "S.append(item) and S.pop()",
      "S.extend(item) and S.remove(item)",
      "S.append(item) and S.pop(0)",
    ],
    correctOptionIndex: 1,
    correctAnswerText: "S.append(item) and S.pop()",
    markingScheme: ["LIFO requires O(1) push/pop at list tail."],
    explanation:
      "Using list end as stack top, append() pushes onto the top and pop() removes from the top in LIFO order.",
    conceptTags: ["Stack", "LIFO", "Python List"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-cs-2",
    subjectId: "computer_science",
    chapterId: "computer_science-slot-2",
    chapterTitle: "File Handling & Database SQL",
    topic: "CSV File Handling",
    category: "Programming",
    difficulty: "Medium",
    marks: 3,
    prompt:
      "Write a Python function count_high_scorers() that reads 'students.csv' using csv.reader and counts records where the 3rd column (Marks) > 85. Why is newline='' passed when opening CSV files?",
    correctAnswerText:
      "def count_high_scorers(): open with newline='', iterate csv.reader, skip header if present, increment when int(row[2]) > 85. newline='' prevents extra blank lines on Windows.",
    markingScheme: [
      "Uses with open('students.csv', 'r', newline='')",
      "Reads via csv.reader and converts row[2] to int/float",
      "Explains newline='' avoids double CRLF translation",
    ],
    explanation:
      "Passing newline='' lets the csv module handle line endings consistently across platforms.",
    conceptTags: ["CSV", "File Handling", "Python"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-eng-1",
    subjectId: "english",
    chapterId: "english-slot-1",
    chapterTitle: "Reading Comprehension & Writing Skills",
    topic: "Formal Notice Writing",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt:
      "Which element is mandatory when drafting a formal school Notice under CBSE Class 12 format?",
    options: [
      "Informal salutation like 'Dear Friends'",
      "Enclosing the notice inside a neat rectangular box with issuing authority and date",
      "Adding a personal signature block at the top left",
      "Writing in first-person singular narrative throughout",
    ],
    correctOptionIndex: 1,
    correctAnswerText:
      "Enclosing the notice inside a neat rectangular box with issuing authority and date",
    markingScheme: ["Box, Organization Name, NOTICE heading, Date, Content, Signatory."],
    explanation:
      "Standard notice format requires an enclosing box, issuing body, NOTICE heading, date, third-person concise details, and signatory designation.",
    conceptTags: ["Notice Writing", "Format"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-eng-2",
    subjectId: "english",
    chapterId: "english-slot-2",
    chapterTitle: "Literature & Analytical Expression",
    topic: "Analytical Answer Framing",
    category: "Short Answer",
    difficulty: "Medium",
    marks: 2,
    prompt:
      "How should you structure a 2-mark CBSE English Core literature response (40–50 words) for full value points?",
    correctAnswerText:
      "State the direct thesis in sentence 1, anchor it with specific textual evidence or character motive in sentence 2, and conclude with thematic significance within ~45 words.",
    markingScheme: [
      "Direct answer to the prompt in opening line",
      "Specific textual reference / literary justification",
      "Adherence to 40-50 word limit",
    ],
    explanation:
      "Examiners award 1 mark for content accuracy and 1 mark for clear, concise expression.",
    conceptTags: ["Answer Structuring", "Value Points"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-pe-1",
    subjectId: "physical_education",
    chapterId: "physical_education-slot-1",
    chapterTitle: "Tournament Planning & Sports Management",
    topic: "Knockout Fixtures",
    category: "MCQ",
    difficulty: "Easy",
    marks: 1,
    prompt:
      "In a knockout tournament with 11 teams, how many byes are given in the first round?",
    options: ["3", "5", "4", "6"],
    correctOptionIndex: 1,
    correctAnswerText: "5",
    markingScheme: ["Next power of 2 = 16; Byes = 16 - 11 = 5."],
    explanation:
      "Number of byes = Next higher power of 2 minus total teams = 16 - 11 = 5.",
    conceptTags: ["Fixture Planning", "Knockout Byes"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "loc-pe-2",
    subjectId: "physical_education",
    chapterId: "physical_education-slot-2",
    chapterTitle: "Biomechanics & Physiology in Sports",
    topic: "Newton's Laws in Sports",
    category: "Case-Based",
    difficulty: "Medium",
    marks: 3,
    prompt:
      "A sprinter pushes backward against starting blocks with greater horizontal force at the start of a 100 m race. Identify which law of motion explains the forward acceleration and explain how friction aids this motion.",
    correctAnswerText:
      "Newton's Third Law (action-reaction) and Second Law (F = ma). Pushing backward on the blocks produces an equal forward reaction force; spike friction prevents slipping.",
    markingScheme: [
      "Identifies Newton's 3rd Law (and 2nd Law for acceleration)",
      "Explains forward reaction force from blocks",
      "States role of static friction / spikes",
    ],
    explanation:
      "The runner applies backward force; the blocks exert equal and opposite forward reaction, accelerated by F = ma while spikes maximize grip.",
    conceptTags: ["Biomechanics", "Newton Laws"],
    sourceType: "manual_local",
    sourceNote: "Local Study Bank (Practice Item — Not an official CBSE PYQ)",
    bookmarked: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

export function filterQuestionsForForge(params: {
  questions: QuestionRecord[];
  subjectId: SubjectId | "all";
  chapterId?: string;
  bookmarkedOnly?: boolean;
  difficulty?: QuestionDifficulty | "Mixed";
  category?: QuestionCategory | "Mixed";
  topicQuery?: string;
}): QuestionRecord[] {
  const topicLower = params.topicQuery?.trim().toLowerCase() ?? "";
  return params.questions.filter((q) => {
    if (params.subjectId !== "all" && q.subjectId !== params.subjectId) {
      return false;
    }
    if (params.chapterId && q.chapterId !== params.chapterId) {
      return false;
    }
    if (params.bookmarkedOnly && !q.bookmarked) {
      return false;
    }
    if (
      params.difficulty &&
      params.difficulty !== "Mixed" &&
      q.difficulty !== params.difficulty
    ) {
      return false;
    }
    if (
      params.category &&
      params.category !== "Mixed" &&
      q.category !== params.category
    ) {
      return false;
    }
    if (topicLower) {
      const hay = `${q.topic} ${q.prompt} ${q.conceptTags.join(" ")}`.toLowerCase();
      if (!hay.includes(topicLower)) return false;
    }
    return true;
  });
}

export function selectOfflineQuestions(params: {
  storedQuestions: QuestionRecord[];
  subjectId: SubjectId | "all";
  chapterId?: string;
  difficulty?: QuestionDifficulty | "Mixed";
  category?: QuestionCategory | "Mixed";
  topicQuery?: string;
  count: number;
  strictChapterOnly?: boolean;
}): QuestionRecord[] {
  // Combine user-stored DB questions + starter local items (deduplicated by id)
  const mergedMap = new Map<string, QuestionRecord>();
  for (const q of params.storedQuestions) mergedMap.set(q.id, q);
  for (const q of STARTER_LOCAL_QUESTIONS) {
    if (!mergedMap.has(q.id)) mergedMap.set(q.id, q);
  }
  const pool = Array.from(mergedMap.values());

  if (params.strictChapterOnly && params.chapterId) {
    return filterQuestionsForForge({
      questions: pool,
      subjectId: params.subjectId,
      chapterId: params.chapterId,
      difficulty: params.difficulty,
      category: params.category,
      topicQuery: params.topicQuery,
    })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, params.count);
  }

  const matches = filterQuestionsForForge({
    questions: pool,
    subjectId: params.subjectId,
    difficulty: params.difficulty,
    category: params.category,
    topicQuery: params.topicQuery,
  });

  // Prioritize chapter-specific questions first, then subject matches
  const prioritized = [...matches].sort((a, b) => {
    const aCh = params.chapterId && a.chapterId === params.chapterId ? 1 : 0;
    const bCh = params.chapterId && b.chapterId === params.chapterId ? 1 : 0;
    if (aCh !== bCh) return bCh - aCh;
    return b.createdAt.localeCompare(a.createdAt);
  });

  if (prioritized.length > 0) {
    return prioritized.slice(0, params.count);
  }

  // Fallback to same-subject questions ignoring strict category/difficulty filter
  const subjectFallback = pool.filter(
    (q) => params.subjectId === "all" || q.subjectId === params.subjectId
  );
  return subjectFallback.slice(0, params.count);
}
