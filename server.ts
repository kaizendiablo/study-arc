import express from "express";
import type { Request, Response } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import type { CurriculumManifest, OfficialPyqCatalogue } from "./src/types";
import { runOfficialCbseMonitor } from "./src/curriculum/pdfExtractor.ts";
import {
  buildCatalogueInventoryAndSummary,
  extractSingleOfficialPdf,
  runOfficialCbsePyqSync,
} from "./src/pyq/officialPyqSync.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()) });
  });

  const manifestFilePath = path.join(__dirname, "public", "curriculum", "cbse-manifest.json");
  const reportFilePath = path.join(__dirname, "public", "curriculum", "cbse-change-report.json");

  const readStoredManifest = async (): Promise<CurriculumManifest | null> => {
    try {
      const raw = await fs.readFile(manifestFilePath, "utf8");
      const parsed = JSON.parse(raw) as CurriculumManifest;
      return parsed?.schema === "study-arc-cbse-manifest" ? parsed : null;
    } catch {
      return null;
    }
  };

  app.get("/api/curriculum/manifest", async (req: Request, res: Response) => {
    const manifest = await readStoredManifest();
    if (!manifest) {
      res.status(404).json({ error: "No CBSE curriculum manifest has been generated yet." });
      return;
    }
    const etag = `"${manifest.checksum}"`;
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "no-cache");
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.json(manifest);
  });

  app.post("/api/curriculum/refresh", async (_req: Request, res: Response) => {
    const previousManifest = await readStoredManifest();
    try {
      const result = await runOfficialCbseMonitor({
        previousManifest,
        generator: "server_sync",
      });

      if (!result.anyNetworkSuccess) {
        res.status(502).json({
          anyNetworkSuccess: false,
          manifest: previousManifest,
          failures: result.failures,
          error:
            "Unable to reach cbseacademic.nic.in from server. Preserving existing verified manifest.",
        });
        return;
      }

      await fs.mkdir(path.dirname(manifestFilePath), { recursive: true });
      await fs.writeFile(
        manifestFilePath,
        `${JSON.stringify(result.manifest, null, 2)}\n`,
        "utf8"
      );
      if (result.manifest.changeReport) {
        await fs.writeFile(
          reportFilePath,
          `${JSON.stringify(result.manifest.changeReport, null, 2)}\n`,
          "utf8"
        );
      }

      res.json({
        anyNetworkSuccess: true,
        manifest: result.manifest,
        failures: result.failures,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected curriculum refresh error.";
      res.status(500).json({
        anyNetworkSuccess: false,
        manifest: previousManifest,
        failures: [message],
        error: message,
      });
    }
  });

  const pyqCataloguePath = path.join(__dirname, "public", "pyq", "cbse-pyq-catalogue.json");

  const readStoredPyqCatalogue = async (): Promise<OfficialPyqCatalogue | null> => {
    try {
      const raw = await fs.readFile(pyqCataloguePath, "utf8");
      const parsed = JSON.parse(raw) as OfficialPyqCatalogue;
      return parsed?.schema === "study-arc-cbse-pyq-catalogue" ? parsed : null;
    } catch {
      return null;
    }
  };

  const writeStoredPyqCatalogue = async (catalogue: OfficialPyqCatalogue): Promise<void> => {
    await fs.mkdir(path.dirname(pyqCataloguePath), { recursive: true });
    const tmpPath = `${pyqCataloguePath}.tmp`;
    await fs.writeFile(tmpPath, `${JSON.stringify(catalogue, null, 2)}\n`, "utf8");
    await fs.rename(tmpPath, pyqCataloguePath);
  };

  app.get("/api/pyq/catalogue", async (req: Request, res: Response) => {
    const catalogue = await readStoredPyqCatalogue();
    if (!catalogue) {
      res.status(404).json({ error: "No official CBSE PYQ catalogue has been generated yet." });
      return;
    }
    const etag = `"${catalogue.generatedAt}-${catalogue.papers.length}-${catalogue.extractedQuestions.length}"`;
    res.setHeader("ETag", etag);
    res.setHeader("Cache-Control", "no-cache");
    if (req.headers["if-none-match"] === etag) {
      res.status(304).end();
      return;
    }
    res.json(catalogue);
  });

  app.post("/api/pyq/refresh", async (_req: Request, res: Response) => {
    const previousCatalogue = await readStoredPyqCatalogue();
    try {
      const result = await runOfficialCbsePyqSync({
        previousCatalogue,
        generator: "server_sync",
        extractDirectPdfs: true,
        includeSamplePapers: true,
      });

      if (!result.anyNetworkSuccess) {
        res.status(502).json({
          anyNetworkSuccess: false,
          catalogue: previousCatalogue,
          failures: result.failures,
          error:
            "Unable to reach official CBSE portals (cbse.gov.in / cbseacademic.nic.in). Preserving existing catalogue.",
        });
        return;
      }

      await writeStoredPyqCatalogue(result.catalogue);
      res.json({
        anyNetworkSuccess: true,
        catalogue: result.catalogue,
        failures: result.failures,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected PYQ catalogue refresh error.";
      res.status(500).json({
        anyNetworkSuccess: false,
        catalogue: previousCatalogue,
        failures: [message],
        error: message,
      });
    }
  });

  app.post("/api/pyq/extract-paper", async (req: Request, res: Response) => {
    const { paperId } = req.body as { paperId?: string };
    if (!paperId || typeof paperId !== "string" || !paperId.trim()) {
      res.status(400).json({ error: "paperId is required." });
      return;
    }
    const catalogue = await readStoredPyqCatalogue();
    if (!catalogue) {
      res.status(404).json({ error: "Official CBSE PYQ catalogue is not available yet." });
      return;
    }
    // Look up paper strictly inside the server's official catalogue (never accept client URLs).
    const paper = catalogue.papers.find(
      (p) => p.id === paperId.trim() && p.managedBy === "official_cbse_sync"
    );
    if (!paper) {
      res.status(404).json({ error: "Official paper record not found in catalogue." });
      return;
    }
    try {
      const extracted = await extractSingleOfficialPdf(paper, { force: true });
      const nextPapers = catalogue.papers.map((p) =>
        p.id === extracted.paper.id ? extracted.paper : p
      );
      const otherQuestions = catalogue.extractedQuestions.filter(
        (q) => q.pyqPaperId !== extracted.paper.id
      );
      const nextQuestions = [...otherQuestions, ...extracted.questions];
      const { inventory, summary } = buildCatalogueInventoryAndSummary(
        nextPapers,
        nextQuestions,
        catalogue.targetSubjects,
        catalogue.targetYears
      );
      const updatedCatalogue: OfficialPyqCatalogue = {
        ...catalogue,
        generatedAt: new Date().toISOString(),
        papers: nextPapers,
        extractedQuestions: nextQuestions,
        inventory,
        summary,
      };
      await writeStoredPyqCatalogue(updatedCatalogue);
      res.json({
        ok: true,
        paper: extracted.paper,
        questions: extracted.questions,
        error: extracted.error,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to extract official PDF.";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/tutor", async (req: Request, res: Response) => {
    try {
      const { subject, chapter, question, mode } = req.body as {
        subject?: string;
        chapter?: string;
        question?: string;
        mode?: "concept" | "derivation" | "marking";
      };

      if (!question || typeof question !== "string" || !question.trim()) {
        res.status(400).json({ error: "Please enter a question or topic to explore." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to enable AI Tutor.",
        });
        return;
      }

      const modeFocus =
        mode === "derivation"
          ? "Focus on step-by-step mathematical/physics derivations, key laws, and formula transitions expected in 3-mark and 5-mark CBSE board answers."
          : mode === "marking"
            ? "Focus on CBSE Board marking scheme checkpoints, value points, common student mistakes to avoid, and diagram/keyword requirements."
            : "Focus on crystal-clear NCERT conceptual intuition, real examples, and concise board-ready summary points.";

      const systemInstruction = [
        "You are an expert CBSE Class 12 Board Exam tutor covering Physics (042), Chemistry (043), Mathematics (041), Computer Science (083), English Core (301), and Physical Education (048).",
        "Keep answers well-structured, concise, accurate to NCERT Class 12 textbooks, and formatted in clean plain markdown sections (Key Concept, Step-by-Step Breakdown, Board Exam Tip).",
        modeFocus,
      ].join(" ");

      const prompt = [
        `Subject: ${subject || "CBSE Class 12"}`,
        chapter ? `Chapter: ${chapter}` : "",
        `Student Query: ${question.trim()}`,
      ]
        .filter(Boolean)
        .join("\n");

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: prompt,
        system_instruction: systemInstruction,
        store: false,
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({ error: "AI Tutor returned an empty response. Please try again." });
        return;
      }

      res.json({ answer });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected AI Tutor error.";
      console.error("[AI Tutor Error]", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/quiz", async (req: Request, res: Response) => {
    try {
      const { subject, chapter, count, difficulty } = req.body as {
        subject?: string;
        chapter?: string;
        count?: number;
        difficulty?: "Foundation" | "Board Standard" | "HOTS";
      };

      if (!subject || !chapter) {
        res.status(400).json({ error: "Subject and chapter are required to generate a quiz." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to enable AI Quiz Generation.",
        });
        return;
      }

      const questionCount = Math.min(Math.max(Number(count) || 4, 3), 5);
      const targetDifficulty = difficulty || "Board Standard";

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: `Generate ${questionCount} CBSE Class 12 ${targetDifficulty} multiple-choice questions for ${subject}, Chapter: "${chapter}". Include NCERT-aligned conceptual, numerical, or assertion-reasoning style questions suitable for board exam practice.`,
        system_instruction:
          "You are a CBSE Class 12 Board Exam paper setter. Return strictly valid JSON matching the schema. Each question must have 4 clear distinct options, a zero-based correctIndex (0 to 3), a concise NCERT-grounded explanation, and a questionType label.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    options: {
                      type: "array",
                      items: { type: "string" },
                    },
                    correctIndex: { type: "integer" },
                    explanation: { type: "string" },
                    questionType: { type: "string" },
                  },
                  required: [
                    "question",
                    "options",
                    "correctIndex",
                    "explanation",
                    "questionType",
                  ],
                },
              },
            },
            required: ["questions"],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "Quiz generator returned an empty response." });
        return;
      }

      const parsed = JSON.parse(raw) as {
        questions?: Array<{
          question: string;
          options: string[];
          correctIndex: number;
          explanation: string;
          questionType: string;
        }>;
      };

      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        res.status(502).json({ error: "Quiz generator did not return valid questions." });
        return;
      }

      res.json({ questions: parsed.questions });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected AI Quiz error.";
      console.error("[AI Quiz Error]", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/questions", async (req: Request, res: Response) => {
    try {
      const { subjectName, chapterTitle, topic, difficulty, category, count } = req.body as {
        subjectId?: string;
        subjectName?: string;
        chapterId?: string;
        chapterTitle?: string;
        topic?: string;
        difficulty?: string;
        category?: string;
        count?: number;
      };

      if (!subjectName || !chapterTitle) {
        res.status(400).json({ error: "subjectName and chapterTitle are required." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini API key is not configured. Offline local question bank will be used.",
        });
        return;
      }

      const qCount = Math.min(10, Math.max(1, Math.round(Number(count) || 4)));
      const targetDiff = difficulty || "Medium";
      const targetCat = category || "Mixed";

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: [
          `Generate ${qCount} CBSE Class 12 practice questions.`,
          `Subject: ${subjectName}`,
          `Chapter: ${chapterTitle}`,
          topic ? `Specific Topic Focus: ${topic}` : "",
          `Difficulty: ${targetDiff}`,
          `Question Category: ${targetCat}`,
          "NEVER claim these are official CBSE Past Year Questions (PYQs) or cite specific past exam years.",
          "For objective categories (MCQ or Assertion and Reason), provide 4 distinct options and a 0-based correctOptionIndex (0..3). For descriptive categories (Short Answer, Long Answer, Numerical Problem, Derivation, Case-Based, Application-Based, Programming, Subject-Specific), leave options as an empty array and provide clear step-by-step markingScheme checkpoints and model correctAnswerText.",
        ]
          .filter(Boolean)
          .join("\n"),
        system_instruction:
          "You are an NCERT-aligned CBSE Class 12 academic question author. Return strictly valid JSON matching the schema. Always keep conceptTags concise and syllabus-accurate.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              questions: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    topic: { type: "string" },
                    category: { type: "string" },
                    difficulty: { type: "string" },
                    marks: { type: "integer" },
                    prompt: { type: "string" },
                    options: { type: "array", items: { type: "string" } },
                    correctOptionIndex: { type: "integer" },
                    correctAnswerText: { type: "string" },
                    markingScheme: { type: "array", items: { type: "string" } },
                    explanation: { type: "string" },
                    conceptTags: { type: "array", items: { type: "string" } },
                  },
                  required: [
                    "topic",
                    "category",
                    "difficulty",
                    "marks",
                    "prompt",
                    "correctAnswerText",
                    "markingScheme",
                    "explanation",
                    "conceptTags",
                  ],
                },
              },
            },
            required: ["questions"],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "AI Question Generator returned an empty response." });
        return;
      }

      const parsed = JSON.parse(raw) as { questions?: unknown[] };
      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        res.status(502).json({ error: "AI Question Generator returned invalid output." });
        return;
      }

      const sanitizedQuestions = parsed.questions.map((item) => {
        if (!item || typeof item !== "object") return item;
        const {
          sourceType: _sourceType,
          pyqYearLabel: _pyqYearLabel,
          pyqYear: _pyqYear,
          pyqSetLabel: _pyqSetLabel,
          pyqPaperCode: _pyqPaperCode,
          pyqPaperId: _pyqPaperId,
          verificationStatus: _verificationStatus,
          verifiedAt: _verifiedAt,
          sourceUrl: _sourceUrl,
          ...safeFields
        } = item as Record<string, unknown>;
        return {
          ...safeFields,
          sourceType: "ai_generated",
        };
      });

      res.json({ questions: sanitizedQuestions });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected AI Question Generator error.";
      console.error("[AI Questions Error]", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/evaluate", async (req: Request, res: Response) => {
    try {
      const {
        chapterTitle,
        category,
        maxMarks,
        prompt,
        markingScheme,
        modelAnswer,
        studentAnswer,
      } = req.body as {
        subjectId?: string;
        chapterTitle?: string;
        category?: string;
        maxMarks?: number;
        prompt?: string;
        markingScheme?: string[];
        modelAnswer?: string;
        studentAnswer?: string;
      };

      if (!prompt || !studentAnswer) {
        res.status(400).json({ error: "Question prompt and studentAnswer are required." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "Gemini API key not configured. Offline rubric check will be used.",
        });
        return;
      }

      const safeMaxMarks = Math.max(1, Math.min(10, Number(maxMarks) || 2));

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: [
          `Chapter: ${chapterTitle || "CBSE Class 12"} (${category || "Descriptive"})`,
          `Max Marks: ${safeMaxMarks}`,
          `Question: ${prompt}`,
          `Expected Marking Scheme Points: ${(markingScheme ?? []).join(" | ")}`,
          `Reference Model Answer: ${modelAnswer || ""}`,
          `Student Written Answer: ${studentAnswer}`,
          "Evaluate fairly against the marking scheme checkpoints. Identify missing concepts, calculation errors, and flawed reasoning clearly.",
        ].join("\n"),
        system_instruction:
          "You are a CBSE Class 12 descriptive answer evaluator providing constructive formative feedback (never claim official CBSE board examiner authority). Return strictly valid JSON.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              marksAwarded: { type: "number" },
              expectedPoints: { type: "array", items: { type: "string" } },
              missingConcepts: { type: "array", items: { type: "string" } },
              calculationErrors: { type: "array", items: { type: "string" } },
              incorrectReasoning: { type: "array", items: { type: "string" } },
              suggestedCorrection: { type: "string" },
              confidence: { type: "string", enum: ["High", "Medium", "Low"] },
            },
            required: [
              "marksAwarded",
              "expectedPoints",
              "missingConcepts",
              "calculationErrors",
              "incorrectReasoning",
              "suggestedCorrection",
              "confidence",
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "AI Evaluator returned an empty response." });
        return;
      }

      const parsed = JSON.parse(raw) as Record<string, unknown>;
      res.json(parsed);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected AI Evaluation error.";
      console.error("[AI Evaluate Error]", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/parse-availability", async (req: Request, res: Response) => {
    try {
      const { text, wakeTime, dateIso } = req.body as {
        text?: string;
        wakeTime?: string;
        dateIso?: string;
      };

      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Please enter your availability description." });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error:
            "Gemini API key is not configured. Offline availability parser will be used.",
        });
        return;
      }

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: JSON.stringify({
          dateIso: dateIso || null,
          defaultWakeTime: wakeTime || "06:30",
          studentText: text.trim(),
          instructions: [
            "Extract commitments (school, coaching, shop, family, personal_project, travel, sleep_rest, other) with flexibility ('fixed' or 'flexible').",
            "Use 24-hour HH:MM strings for startTime/endTime when explicitly given; otherwise null.",
            "NEVER fabricate exact start/end times or durations if omitted — mark ambiguous: true and add a concise clarification question.",
            "Extract declaredStudyMinutes, totalFreeMinutes, sleepMinutes (in integer minutes) when mentioned, otherwise null.",
            "List any cancelled categories (e.g. 'coaching' if 'no coaching today' or 'coaching cancelled').",
            "Set rescheduleSignal to one of: none, less_time, more_time, unexpected_work, cancelled_commitment, extra_assignment.",
          ],
        }),
        system_instruction:
          "You are Study Arc's personal availability extractor. Convert a student's natural-language daily schedule into strictly valid JSON matching the schema. Always ask for clarification instead of guessing missing times or durations.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              declaredStudyMinutes: { type: ["integer", "null"] },
              totalFreeMinutes: { type: ["integer", "null"] },
              sleepMinutes: { type: ["integer", "null"] },
              dayTypeHint: {
                type: ["string", "null"],
                enum: ["school_day", "coaching_day", "holiday", "weekend", "custom", null],
              },
              commitments: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string" },
                    category: {
                      type: "string",
                      enum: [
                        "school",
                        "coaching",
                        "shop",
                        "family",
                        "personal_project",
                        "travel",
                        "sleep_rest",
                        "other",
                      ],
                    },
                    flexibility: { type: "string", enum: ["fixed", "flexible"] },
                    startTime: { type: ["string", "null"] },
                    endTime: { type: ["string", "null"] },
                    durationMinutes: { type: ["integer", "null"] },
                    ambiguous: { type: "boolean" },
                    ambiguityReason: { type: ["string", "null"] },
                  },
                  required: ["label", "category", "flexibility", "ambiguous"],
                },
              },
              cancelledCategories: {
                type: "array",
                items: { type: "string" },
              },
              clarifications: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    field: {
                      type: "string",
                      enum: ["startTime", "endTime", "durationMinutes", "studyBudget", "general"],
                    },
                    question: { type: "string" },
                    commitmentLabel: { type: ["string", "null"] },
                  },
                  required: ["field", "question"],
                },
              },
              rescheduleSignal: {
                type: "string",
                enum: [
                  "none",
                  "less_time",
                  "more_time",
                  "unexpected_work",
                  "cancelled_commitment",
                  "extra_assignment",
                ],
              },
              summaryNotes: {
                type: "array",
                items: { type: "string" },
              },
            },
            required: [
              "commitments",
              "cancelledCategories",
              "clarifications",
              "rescheduleSignal",
              "summaryNotes",
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "AI availability parser returned an empty response." });
        return;
      }

      const parsed = JSON.parse(raw) as Record<string, unknown>;
      res.json(parsed);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected availability parsing error.";
      console.error("[AI Parse Availability Error]", message);
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ai/planner", async (req: Request, res: Response) => {
    try {
      const {
        scope,
        targetDate,
        todayIso,
        dailyAvailableMinutes,
        alreadyScheduledTodayMinutes,
        academicLevel,
        preferredSubjects,
        overdueCount,
        adherenceStats,
        revisionsDueCount,
        upcomingExams,
        topRecommendations,
        commitments,
        freeSlots,
        bufferMinutes,
        availabilityMode,
        rescheduleMode,
        rescheduleTrigger,
        examStrategyNote,
        instructions,
      } = req.body as {
        scope?: "daily" | "weekly";
        targetDate?: string;
        todayIso?: string;
        dailyAvailableMinutes?: number;
        alreadyScheduledTodayMinutes?: number;
        academicLevel?: string;
        preferredSubjects?: string[];
        overdueCount?: number;
        adherenceStats?: { completedTasks: number; pendingTasks: number };
        revisionsDueCount?: number;
        upcomingExams?: Array<{ title: string; subjectId: string; examDate: string }>;
        topRecommendations?: Array<{
          chapterId: string;
          subjectId: string;
          chapterTitle: string;
          recommendedQuestionCount: number;
          recommendedDifficulty: string;
          needsConceptualLearning: boolean;
          revisionDue: boolean;
          marksWeight?: number;
          weightageVerified?: boolean;
          internalImportance?: string;
          progressPercent?: number;
          reasons: string[];
        }>;
        commitments?: Array<{
          label: string;
          category: string;
          flexibility: string;
          startTime?: string | null;
          endTime?: string | null;
          durationMinutes?: number | null;
        }>;
        freeSlots?: Array<{ startTime: string; endTime: string; durationMinutes: number }>;
        bufferMinutes?: number;
        availabilityMode?: "low" | "normal" | "high";
        rescheduleMode?: boolean;
        rescheduleTrigger?: string;
        examStrategyNote?: string;
        instructions?: string;
      };

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "Gemini API key not configured. Rule-based adaptive planner will be used.",
        });
        return;
      }

      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: JSON.stringify({
          scope: scope || "daily",
          targetDate,
          todayIso,
          dailyAvailableMinutes,
          alreadyScheduledTodayMinutes,
          academicLevel,
          preferredSubjects,
          overdueCount,
          adherenceStats,
          revisionsDueCount,
          upcomingExams,
          topRecommendations,
          commitments: commitments ?? [],
          freeSlots: freeSlots ?? [],
          bufferMinutes: bufferMinutes ?? 15,
          availabilityMode: availabilityMode || "normal",
          rescheduleMode: Boolean(rescheduleMode),
          rescheduleTrigger: rescheduleTrigger || null,
          examStrategyNote: examStrategyNote || "",
          studentInstructions: instructions || "",
          rules: [
            "ONLY use chapterId and subjectId values provided inside topRecommendations.",
            "NEVER schedule study blocks during fixed commitments; only fit inside freeSlots respecting bufferMinutes.",
            "Total plannedMinutes per day MUST NEVER exceed dailyAvailableMinutes.",
            "Include a short Break (10m) after >= 50m focused study when budget permits.",
            "When availabilityMode is 'low', prioritize essential revision, weak/high-weightage chapters, and keep question counts realistic (2-4 Qs).",
            "When availabilityMode is 'high', include extra practice and timed mock-test preparation without overloading.",
            "Do NOT delete or overwrite completed/historical tasks; propose clean blocks with clear reason and completionCriteria.",
          ],
        }),
        system_instruction:
          "You are Study Arc's adaptive academic scheduler. Return strictly valid JSON proposing realistic study blocks (Learning, Practice, Assessment, Revision, Break) using ONLY chapterIds from topRecommendations, respecting fixed commitments and dailyAvailableMinutes strictly.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              summaryReason: { type: "string" },
              blocks: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    title: { type: "string" },
                    subjectId: { type: "string" },
                    chapterId: { type: "string" },
                    topic: { type: "string" },
                    taskType: {
                      type: "string",
                      enum: ["Learning", "Practice", "Assessment", "Revision", "Break"],
                    },
                    plannedDate: { type: "string" },
                    plannedMinutes: { type: "integer" },
                    priority: { type: "string", enum: ["Low", "Medium", "High"] },
                    recommendedQuestionCount: { type: "integer" },
                    difficulty: {
                      type: "string",
                      enum: ["Easy", "Medium", "Hard", "Board Level"],
                    },
                    reason: { type: "string" },
                    completionCriteria: { type: "string" },
                  },
                  required: [
                    "title",
                    "subjectId",
                    "chapterId",
                    "topic",
                    "taskType",
                    "plannedDate",
                    "plannedMinutes",
                    "priority",
                    "reason",
                    "completionCriteria",
                  ],
                },
              },
            },
            required: ["summaryReason", "blocks"],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: "AI Planner returned an empty response." });
        return;
      }

      const parsed = JSON.parse(raw) as { summaryReason?: string; blocks?: unknown[] };
      res.json(parsed);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected AI Planner error.";
      console.error("[AI Planner Error]", message);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Study Arc running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start Study Arc server:", err);
  process.exit(1);
});
