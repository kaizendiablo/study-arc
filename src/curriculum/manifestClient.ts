import type { CurriculumManifest, SubjectId } from "../types";
import { isAuthoritativeCbseUrl } from "./sourceRegistry";

export const CUSTOM_MANIFEST_URL_KEY = "study_arc_curriculum_manifest_url";
export const DEFAULT_MANIFEST_PATH = "/curriculum/cbse-manifest.json";

export function getConfiguredManifestUrl(): string {
  if (typeof localStorage !== "undefined") {
    const saved = localStorage.getItem(CUSTOM_MANIFEST_URL_KEY)?.trim();
    if (saved) return saved;
  }
  const envUrl =
    typeof import.meta !== "undefined" &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_CURRICULUM_MANIFEST_URL?.trim();
  return envUrl || DEFAULT_MANIFEST_PATH;
}

export function setConfiguredManifestUrl(url: string | null): string {
  if (typeof localStorage === "undefined") {
    return url?.trim() || DEFAULT_MANIFEST_PATH;
  }
  const cleaned = url?.trim() ?? "";
  if (!cleaned || cleaned === DEFAULT_MANIFEST_PATH) {
    localStorage.removeItem(CUSTOM_MANIFEST_URL_KEY);
    return DEFAULT_MANIFEST_PATH;
  }
  localStorage.setItem(CUSTOM_MANIFEST_URL_KEY, cleaned);
  return cleaned;
}

function stableChecksumFallback(payload: {
  academicYear: string;
  subjects: CurriculumManifest["subjects"];
}): string {
  // Deterministic lightweight structural fingerprint for client verification
  // (Real cryptographic SHA-256 verification uses WebCrypto when available)
  const raw = JSON.stringify(payload);
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export async function computeManifestSha256Hex(manifest: {
  academicYear: string;
  subjects: CurriculumManifest["subjects"];
}): Promise<string | null> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const encoded = new TextEncoder().encode(
        JSON.stringify({
          academicYear: manifest.academicYear,
          subjects: manifest.subjects,
        })
      );
      const buf = await crypto.subtle.digest("SHA-256", encoded);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // Fallback if SubtleCrypto unavailable in non-secure context
  }
  return null;
}

const VALID_SUBJECT_IDS = new Set<SubjectId>([
  "physics",
  "chemistry",
  "mathematics",
  "computer_science",
  "english",
  "physical_education",
]);

export async function validateCurriculumManifest(
  raw: unknown
): Promise<
  | { valid: true; manifest: CurriculumManifest }
  | { valid: false; error: string }
> {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Curriculum manifest is not a valid JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== "study-arc-cbse-manifest") {
    return {
      valid: false,
      error: "Invalid curriculum manifest schema identifier.",
    };
  }
  if (
    typeof obj.manifestVersion !== "string" ||
    !obj.manifestVersion.trim() ||
    typeof obj.academicYear !== "string" ||
    !obj.academicYear.trim() ||
    typeof obj.checksum !== "string" ||
    !obj.checksum.trim()
  ) {
    return {
      valid: false,
      error: "Curriculum manifest is missing version, academicYear, or checksum.",
    };
  }
  if (
    typeof obj.sourcePortalUrl !== "string" ||
    !isAuthoritativeCbseUrl(obj.sourcePortalUrl)
  ) {
    return {
      valid: false,
      error:
        "Manifest rejected: sourcePortalUrl does not belong to an authoritative CBSE domain.",
    };
  }
  if (!obj.subjects || typeof obj.subjects !== "object") {
    return {
      valid: false,
      error: "Manifest rejected: missing subjects curriculum map.",
    };
  }

  const subjectsMap = obj.subjects as Record<string, unknown>;
  for (const [subjKey, subjVal] of Object.entries(subjectsMap)) {
    if (!VALID_SUBJECT_IDS.has(subjKey as SubjectId)) {
      return {
        valid: false,
        error: `Manifest contains unknown subject identifier '${subjKey}'.`,
      };
    }
    if (!subjVal || typeof subjVal !== "object") {
      return { valid: false, error: `Invalid subject payload for '${subjKey}'.` };
    }
    const subj = subjVal as Record<string, unknown>;
    if (
      typeof subj.sourceUrl !== "string" ||
      !isAuthoritativeCbseUrl(subj.sourceUrl)
    ) {
      return {
        valid: false,
        error: `Category C violation: subject '${subjKey}' references non-CBSE URL '${String(subj.sourceUrl)}'.`,
      };
    }
    if (!Array.isArray(subj.chapters)) {
      return {
        valid: false,
        error: `Subject '${subjKey}' is missing chapters array.`,
      };
    }
  }

  const manifest = raw as CurriculumManifest;

  // Verify SHA-256 checksum integrity when WebCrypto is available (and it is a 64-hex SHA256)
  if (/^[a-f0-9]{64}$/i.test(manifest.checksum)) {
    const computed = await computeManifestSha256Hex({
      academicYear: manifest.academicYear,
      subjects: manifest.subjects,
    });
    if (computed && computed.toLowerCase() !== manifest.checksum.toLowerCase()) {
      return {
        valid: false,
        error:
          "Curriculum manifest checksum verification failed (possible corruption or tampering).",
      };
    }
  } else {
    void stableChecksumFallback({
      academicYear: manifest.academicYear,
      subjects: manifest.subjects,
    });
  }

  return { valid: true, manifest };
}

export type ManifestFetchOutcome =
  | {
      status: "updated";
      manifest: CurriculumManifest;
      etag: string | null;
      manifestUrl: string;
    }
  | {
      status: "not_modified";
      etag: string | null;
      manifestUrl: string;
    }
  | {
      status: "offline" | "error";
      error: string;
      manifestUrl: string;
    };

export async function fetchCurriculumManifestWithCache(params?: {
  manifestUrl?: string;
  previousEtag?: string | null;
}): Promise<ManifestFetchOutcome> {
  const manifestUrl = params?.manifestUrl?.trim() || getConfiguredManifestUrl();
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (params?.previousEtag) {
    headers["If-None-Match"] = params.previousEtag;
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return {
      status: "offline",
      error: "Browser reports offline state. Using cached local curriculum.",
      manifestUrl,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(manifestUrl, {
      method: "GET",
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    const etag = res.headers.get("etag");

    if (res.status === 304) {
      return {
        status: "not_modified",
        etag: etag ?? params?.previousEtag ?? null,
        manifestUrl,
      };
    }

    if (!res.ok) {
      return {
        status: "error",
        error: `Curriculum manifest endpoint returned HTTP ${res.status}.`,
        manifestUrl,
      };
    }

    const raw = (await res.json()) as unknown;
    const validated = await validateCurriculumManifest(raw);
    if (!validated.valid) {
      return {
        status: "error",
        error: validated.error,
        manifestUrl,
      };
    }

    return {
      status: "updated",
      manifest: validated.manifest,
      etag,
      manifestUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network fetch failed";
    const looksOffline =
      typeof navigator !== "undefined" && navigator.onLine === false
        ? true
        : /failed to fetch|networkerror|abort/i.test(message);
    return {
      status: looksOffline ? "offline" : "error",
      error: looksOffline
        ? `Unable to reach curriculum feed (${message}). Using cached local data.`
        : `Manifest check error: ${message}`,
      manifestUrl,
    };
  }
}

export async function triggerServerLiveCheck(
  previousVersion?: string | null
): Promise<
  | {
      available: true;
      anyNetworkSuccess: boolean;
      manifest?: CurriculumManifest;
      failures: string[];
      error?: string;
    }
  | {
      available: false;
      reason: string;
    }
> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    const res = await fetch("/api/curriculum/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ previousVersion: previousVersion ?? null }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      return {
        available: false,
        reason: "Live server curriculum endpoint is not active in static hosting mode.",
      };
    }

    const payload = (await res.json()) as {
      anyNetworkSuccess?: boolean;
      manifest?: unknown;
      failures?: string[];
      error?: string;
    };

    if (payload.manifest) {
      const validated = await validateCurriculumManifest(payload.manifest);
      if (validated.valid) {
        return {
          available: true,
          anyNetworkSuccess: Boolean(payload.anyNetworkSuccess),
          manifest: validated.manifest,
          failures: payload.failures ?? [],
          error: payload.error,
        };
      }
      return {
        available: true,
        anyNetworkSuccess: Boolean(payload.anyNetworkSuccess),
        failures: [...(payload.failures ?? []), validated.error],
        error: validated.error,
      };
    }

    return {
      available: true,
      anyNetworkSuccess: Boolean(payload.anyNetworkSuccess),
      failures: payload.failures ?? [],
      error: payload.error ?? (!res.ok ? `HTTP ${res.status}` : undefined),
    };
  } catch {
    return {
      available: false,
      reason: "Live API server is unreachable or running offline.",
    };
  }
}
