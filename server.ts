import express from "express";
import type { Request, Response } from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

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
