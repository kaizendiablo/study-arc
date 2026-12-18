import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { CurriculumManifest, SubjectId } from "../src/types";
import { runOfficialCbseMonitor } from "../src/curriculum/pdfExtractor";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const MANIFEST_PATH = path.join(ROOT_DIR, "public", "curriculum", "cbse-manifest.json");
const REPORT_PATH = path.join(ROOT_DIR, "public", "curriculum", "cbse-change-report.json");

async function readExistingManifest(): Promise<CurriculumManifest | null> {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, "utf8");
    const parsed = JSON.parse(raw) as CurriculumManifest;
    if (parsed && parsed.schema === "study-arc-cbse-manifest") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function main() {
  const previousManifest = await readExistingManifest();
  const generator: CurriculumManifest["generator"] =
    process.env.GITHUB_ACTIONS === "true" ? "github_actions" : "baseline_extractor";

  console.log(`[CBSE Monitor] Starting official curriculum check (${generator})...`);
  const result = await runOfficialCbseMonitor({
    previousManifest,
    generator,
  });

  if (!result.anyNetworkSuccess) {
    console.error("[CBSE Monitor] All official CBSE network requests failed:");
    for (const f of result.failures) console.error("  -", f);
    if (previousManifest) {
      console.log("[CBSE Monitor] Preserving existing manifest cleanly.");
      process.exitCode = 0;
      return;
    }
    process.exitCode = 1;
    return;
  }

  await fs.mkdir(path.dirname(MANIFEST_PATH), { recursive: true });
  await fs.writeFile(
    MANIFEST_PATH,
    `${JSON.stringify(result.manifest, null, 2)}\n`,
    "utf8"
  );
  if (result.manifest.changeReport) {
    await fs.writeFile(
      REPORT_PATH,
      `${JSON.stringify(result.manifest.changeReport, null, 2)}\n`,
      "utf8"
    );
  }

  console.log(
    `[CBSE Monitor] Manifest written: version=${result.manifest.manifestVersion}, year=${result.manifest.academicYear}`
  );
  for (const subjId of Object.keys(result.manifest.subjects) as SubjectId[]) {
    const subj = result.manifest.subjects[subjId];
    if (!subj) continue;
    console.log(
      `  • ${subj.subjectName} (${subj.subjectCode}): ${subj.chapters.length} chapters | reliable=${subj.extractionReliable} | hash=${subj.documentHash.slice(0, 12)}`
    );
    if (subj.extractionWarnings.length > 0) {
      console.log(`    warnings: ${subj.extractionWarnings.join(" | ")}`);
    }
  }
  if (result.failures.length > 0) {
    console.warn("[CBSE Monitor] Non-fatal source warnings:");
    for (const f of result.failures) console.warn("  -", f);
  }
  if (result.manifest.changeReport) {
    console.log(`[CBSE Monitor] Change summary: ${result.manifest.changeReport.summary}`);
  }
}

main().catch((err) => {
  console.error("[CBSE Monitor] Fatal error:", err);
  process.exit(1);
});
