import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runOfficialCbsePyqSync } from "../src/pyq/officialPyqSync.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outPath = path.join(__dirname, "..", "public", "pyq", "cbse-pyq-catalogue.json");

async function main() {
  let prev = null;
  try {
    const raw = await fs.readFile(outPath, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed?.schema === "study-arc-cbse-pyq-catalogue") prev = parsed;
  } catch {
    // First run
  }

  console.log("Running official CBSE Class XII PYQ sync (2022–2026)...");
  const result = await runOfficialCbsePyqSync({
    previousCatalogue: prev,
    generator: "cli_seed",
    extractDirectPdfs: true,
    includeSamplePapers: true,
  });

  if (!result.anyNetworkSuccess) {
    console.error("No official CBSE portal responded:", result.failures);
    process.exit(1);
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, `${JSON.stringify(result.catalogue, null, 2)}\n`, "utf8");

  const s = result.catalogue.summary;
  console.log("SYNC COMPLETE:");
  console.log(JSON.stringify(s, null, 2));
  console.log("Failures count:", result.failures.length);
  if (result.failures.length > 0) {
    console.log("Sample failures:", result.failures.slice(0, 10));
  }
}

main().catch((err) => {
  console.error("Fatal sync error:", err);
  process.exit(1);
});
