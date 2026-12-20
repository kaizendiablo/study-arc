import crypto from "node:crypto";
import zlib from "node:zlib";

export interface ZipSecurityLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalUncompressedBytes: number;
  maxCompressionRatio: number;
}

export const DEFAULT_ZIP_SECURITY_LIMITS: ZipSecurityLimits = {
  maxEntries: 60,
  maxEntryBytes: 25 * 1024 * 1024, // 25 MB per PDF
  maxTotalUncompressedBytes: 180 * 1024 * 1024, // 180 MB total extracted
  maxCompressionRatio: 100,
};

export interface ExtractedZipPdfEntry {
  entryName: string;
  baseName: string;
  data: Buffer;
  sha256: string;
  compressedSize: number;
  uncompressedSize: number;
  setHint?: string;
  paperCodeHint?: string;
}

export interface SafeZipExtractionResult {
  pdfs: ExtractedZipPdfEntry[];
  skippedEntries: Array<{ entryName: string; reason: string }>;
  rejectedEntries: Array<{ entryName: string; reason: string }>;
  duplicateEntries: Array<{ entryName: string; duplicateOf: string }>;
  totalEntriesRead: number;
  totalUncompressedBytes: number;
}

const EOCD_SIG = 0x06054b50;
const CDH_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

const HARMLESS_METADATA_BASENAMES = new Set([
  ".ds_store",
  "thumbs.db",
  "desktop.ini",
]);

const NON_ENGLISH_OR_ALT_PATTERN =
  /(?:punjabi|hindi|urdu|bengali|tamil|telugu|gujarati|marathi|kannada|malayalam|assamese|odia|oriya|nepali|sanskrit|tibetan|mizo|sindhi|\bvic\b|visually\s*impaired|\bblind\b|\(b\)|_hi\.pdf|\bhi_)/i;

function sha256Hex(data: Buffer | Uint8Array): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

/**
 * Validates that a ZIP entry path cannot escape an extraction root or spoof types.
 */
export function validateZipEntryPath(rawEntryName: string): {
  safe: boolean;
  normalized: string;
  reason?: string;
} {
  if (!rawEntryName || typeof rawEntryName !== "string") {
    return { safe: false, normalized: "", reason: "Empty entry name" };
  }
  if (rawEntryName.includes("\0")) {
    return { safe: false, normalized: "", reason: "Null byte in entry path" };
  }
  // Normalize Windows-created ZIP separators to POSIX '/' BEFORE checking
  // for traversal ('..'), leading root '/', or drive prefixes.
  const unixPath = rawEntryName.replace(/\\/g, "/");
  if (unixPath.startsWith("/") || /^[A-Za-z]:/.test(unixPath)) {
    return { safe: false, normalized: "", reason: "Absolute path rejected" };
  }

  const segments = unixPath.split("/");
  for (const seg of segments) {
    if (seg === "..") {
      return { safe: false, normalized: "", reason: "Path traversal ('..') rejected" };
    }
  }

  const cleaned = segments.filter((s) => s !== "" && s !== ".").join("/");
  return { safe: true, normalized: cleaned };
}

/**
 * Extracts optional paper set / Q.P. code hints from official CBSE PDF filenames.
 * Examples:
 * - "English_Core/1-S-1_English Core.pdf" -> { paperCodeHint: "1/S/1", setHint: "Set-1" }
 * - "55-1-2_Physics.pdf" -> { paperCodeHint: "55/1/2", setHint: "Set-2" }
 * - "65_2_3.pdf" -> { paperCodeHint: "65/2/3", setHint: "Set-3" }
 */
export function inferHintsFromPdfEntryName(entryName: string): {
  setHint?: string;
  paperCodeHint?: string;
} {
  const baseName = entryName.split("/").pop() ?? entryName;
  const stem = baseName.replace(/\.pdf$/i, "").trim();

  // Pattern: 1-S-2_English Core, 55-1-3_Physics, 65_2_1, 30-4-1
  const codeMatch = stem.match(/(?:^|[^A-Za-z0-9])(\d{1,3})[\-_/]([1-9S])[\-_/]([1-4])(?:$|[^A-Za-z0-9])/i);
  if (codeMatch) {
    const seg1 = codeMatch[1];
    const seg2 = codeMatch[2].toUpperCase();
    const seg3 = codeMatch[3];
    return {
      paperCodeHint: `${seg1}/${seg2}/${seg3}`,
      setHint: `Set-${seg3}`,
    };
  }

  const setWordMatch = stem.match(/(?:^|[^A-Za-z0-9])SET[\s_\-]*([1-4])(?:$|[^A-Za-z0-9])/i);
  if (setWordMatch) {
    return { setHint: `Set-${setWordMatch[1]}` };
  }

  return {};
}

export function isQuestionPaperPdfCandidate(entryName: string): {
  include: boolean;
  reason?: string;
} {
  const baseName = (entryName.split("/").pop() ?? entryName).toLowerCase();
  if (!baseName.endsWith(".pdf")) {
    return { include: false, reason: "Not a PDF file" };
  }
  if (entryName.startsWith("__MACOSX/") || baseName.startsWith("._")) {
    return { include: false, reason: "macOS metadata file" };
  }
  if (NON_ENGLISH_OR_ALT_PATTERN.test(entryName)) {
    return {
      include: false,
      reason: "Regional-language or alternate (non-English main) PDF skipped",
    };
  }
  if (/marking[\s_\-]*scheme|\bms\b|answer[\s_\-]*key/i.test(baseName)) {
    return {
      include: false,
      reason: "Marking scheme PDF kept separate from question papers",
    };
  }
  return { include: true };
}

function findEocdOffset(zipBuffer: Buffer): number {
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === EOCD_SIG) {
      return i;
    }
  }
  return -1;
}

/**
 * Pure TypeScript safe ZIP extractor using Node's built-in `zlib.inflateRawSync`.
 * - Never invokes a shell or writes untrusted archive paths to disk.
 * - Rejects path traversal, symlinks, unexpected file types, and oversized/bomb archives.
 * - Deduplicates identical PDFs inside an archive via SHA-256 fingerprints.
 */
export function extractSafePdfsFromZipBuffer(
  zipBuffer: Buffer,
  limits: Partial<ZipSecurityLimits> = {}
): SafeZipExtractionResult {
  const effLimits: ZipSecurityLimits = {
    ...DEFAULT_ZIP_SECURITY_LIMITS,
    ...limits,
  };

  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 22) {
    throw new Error("Invalid ZIP buffer: file is too small.");
  }

  const eocdOffset = findEocdOffset(zipBuffer);
  if (eocdOffset < 0) {
    throw new Error("Invalid ZIP archive: End of Central Directory record not found.");
  }

  const totalEntriesDeclared = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);

  if (totalEntriesDeclared > effLimits.maxEntries) {
    throw new Error(
      `ZIP archive exceeds safe entry limit (${totalEntriesDeclared} > ${effLimits.maxEntries}).`
    );
  }
  if (cdOffset + cdSize > zipBuffer.length) {
    throw new Error("Invalid ZIP archive: Central Directory extends beyond file bounds.");
  }

  const pdfs: ExtractedZipPdfEntry[] = [];
  const skippedEntries: Array<{ entryName: string; reason: string }> = [];
  const rejectedEntries: Array<{ entryName: string; reason: string }> = [];
  const duplicateEntries: Array<{ entryName: string; duplicateOf: string }> = [];
  const seenShaToName = new Map<string, string>();

  let offset = cdOffset;
  let totalUncompressedBytes = 0;

  for (let i = 0; i < totalEntriesDeclared; i++) {
    if (offset + 46 > zipBuffer.length || zipBuffer.readUInt32LE(offset) !== CDH_SIG) {
      throw new Error("Corrupted ZIP archive: invalid Central Directory header.");
    }

    const versionMadeBy = zipBuffer.readUInt16LE(offset + 4);
    const generalPurposeFlag = zipBuffer.readUInt16LE(offset + 8);
    const compressionMethod = zipBuffer.readUInt16LE(offset + 10);
    const compressedSize = zipBuffer.readUInt32LE(offset + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(offset + 24);
    const fileNameLen = zipBuffer.readUInt16LE(offset + 28);
    const extraLen = zipBuffer.readUInt16LE(offset + 30);
    const commentLen = zipBuffer.readUInt16LE(offset + 32);
    const externalFileAttrs = zipBuffer.readUInt32LE(offset + 38);
    const localHeaderOffset = zipBuffer.readUInt32LE(offset + 42);

    const nameStart = offset + 46;
    const nameEnd = nameStart + fileNameLen;
    if (nameEnd > zipBuffer.length) {
      throw new Error("Corrupted ZIP archive: truncated entry filename.");
    }
    const rawName = zipBuffer.subarray(nameStart, nameEnd).toString("utf8");
    offset = nameEnd + extraLen + commentLen;

    // Validate path traversal & unsafe characters first
    const pathCheck = validateZipEntryPath(rawName);
    if (!pathCheck.safe) {
      rejectedEntries.push({
        entryName: rawName.slice(0, 120),
        reason: pathCheck.reason ?? "Unsafe entry path",
      });
      continue;
    }

    // Skip directories cleanly (POSIX '/' or Windows '\\')
    if (rawName.endsWith("/") || rawName.endsWith("\\")) {
      continue;
    }

    // Reject Unix symlinks (externalFileAttrs >> 16 file mode S_IFLNK = 0o120000)
    const isUnixAttrs = (versionMadeBy >> 8) === 3;
    if (isUnixAttrs) {
      const fileType = (externalFileAttrs >>> 16) & 0o170000;
      if (fileType === 0o120000) {
        rejectedEntries.push({
          entryName: pathCheck.normalized,
          reason: "Symbolic link entry rejected",
        });
        continue;
      }
    }

    // Skip harmless OS metadata files
    const baseName = pathCheck.normalized.split("/").pop() ?? pathCheck.normalized;
    if (
      pathCheck.normalized.startsWith("__MACOSX/") ||
      baseName.startsWith("._") ||
      HARMLESS_METADATA_BASENAMES.has(baseName.toLowerCase())
    ) {
      skippedEntries.push({
        entryName: pathCheck.normalized,
        reason: "OS metadata file skipped",
      });
      continue;
    }

    // Reject non-PDF unexpected file types
    if (!baseName.toLowerCase().endsWith(".pdf")) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Unexpected file type (only PDF files are accepted)",
      });
      continue;
    }

    // Filter out regional/alternate PDFs before inflating
    const candidateCheck = isQuestionPaperPdfCandidate(pathCheck.normalized);
    if (!candidateCheck.include) {
      skippedEntries.push({
        entryName: pathCheck.normalized,
        reason: candidateCheck.reason ?? "Non-target PDF skipped",
      });
      continue;
    }

    // Skip encrypted PDFs cleanly (never crash or fabricate)
    if ((generalPurposeFlag & 0x1) !== 0) {
      skippedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Encrypted ZIP entry skipped",
      });
      continue;
    }

    // Enforce size and compression-ratio bomb checks BEFORE inflating
    if (uncompressedSize > effLimits.maxEntryBytes) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: `PDF exceeds per-entry size cap (${Math.round(effLimits.maxEntryBytes / (1024 * 1024))} MB)`,
      });
      continue;
    }
    if (totalUncompressedBytes + uncompressedSize > effLimits.maxTotalUncompressedBytes) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Archive exceeds total uncompressed extraction cap",
      });
      continue;
    }
    if (
      compressedSize > 0 &&
      uncompressedSize / compressedSize > effLimits.maxCompressionRatio
    ) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Suspicious compression ratio rejected",
      });
      continue;
    }

    // Validate local file header & decompress safely
    if (
      localHeaderOffset + 30 > zipBuffer.length ||
      zipBuffer.readUInt32LE(localHeaderOffset) !== LFH_SIG
    ) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Corrupted local file header",
      });
      continue;
    }

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Truncated compressed entry data",
      });
      continue;
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    try {
      if (compressionMethod === 0) {
        data = Buffer.from(compressedSlice);
      } else if (compressionMethod === 8) {
        data = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: effLimits.maxEntryBytes,
        });
      } else {
        skippedEntries.push({
          entryName: pathCheck.normalized,
          reason: `Unsupported ZIP compression method (${compressionMethod})`,
        });
        continue;
      }
    } catch (err) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: `Decompression failed: ${err instanceof Error ? err.message : "unknown error"}`,
      });
      continue;
    }

    // Validate PDF magic signature ("%PDF-")
    if (data.length < 5 || data.subarray(0, 5).toString("ascii") !== "%PDF-") {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "File extension is .pdf but content does not start with valid PDF header",
      });
      continue;
    }

    totalUncompressedBytes += data.length;
    if (totalUncompressedBytes > effLimits.maxTotalUncompressedBytes) {
      rejectedEntries.push({
        entryName: pathCheck.normalized,
        reason: "Actual uncompressed size exceeded archive cap",
      });
      break;
    }

    const sha256 = sha256Hex(data);
    const existingDuplicateOf = seenShaToName.get(sha256);
    if (existingDuplicateOf) {
      duplicateEntries.push({
        entryName: pathCheck.normalized,
        duplicateOf: existingDuplicateOf,
      });
      continue;
    }
    seenShaToName.set(sha256, pathCheck.normalized);

    const hints = inferHintsFromPdfEntryName(pathCheck.normalized);
    pdfs.push({
      entryName: pathCheck.normalized,
      baseName,
      data,
      sha256,
      compressedSize,
      uncompressedSize: data.length,
      setHint: hints.setHint,
      paperCodeHint: hints.paperCodeHint,
    });
  }

  return {
    pdfs,
    skippedEntries,
    rejectedEntries,
    duplicateEntries,
    totalEntriesRead: totalEntriesDeclared,
    totalUncompressedBytes,
  };
}
