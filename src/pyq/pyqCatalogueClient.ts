import type { OfficialPyqCatalogue, PyqPaperRecord, QuestionRecord } from "../types";

export interface PyqSyncClientMeta {
  lastSyncedAt: string | null;
  catalogueGeneratedAt: string | null;
  source: "server_api" | "static_bundle" | null;
  lastError: string | null;
}

const SYNC_META_STORAGE_KEY = "study_arc_pyq_sync_meta_v1";

export function loadPyqSyncMeta(): PyqSyncClientMeta {
  if (typeof localStorage === "undefined") {
    return {
      lastSyncedAt: null,
      catalogueGeneratedAt: null,
      source: null,
      lastError: null,
    };
  }
  try {
    const raw = localStorage.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) throw new Error("empty");
    const parsed = JSON.parse(raw) as Partial<PyqSyncClientMeta>;
    return {
      lastSyncedAt: parsed.lastSyncedAt ?? null,
      catalogueGeneratedAt: parsed.catalogueGeneratedAt ?? null,
      source: parsed.source ?? null,
      lastError: parsed.lastError ?? null,
    };
  } catch {
    return {
      lastSyncedAt: null,
      catalogueGeneratedAt: null,
      source: null,
      lastError: null,
    };
  }
}

export function savePyqSyncMeta(meta: PyqSyncClientMeta): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(SYNC_META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchStoredOfficialPyqCatalogue(): Promise<{
  catalogue: OfficialPyqCatalogue | null;
  source: "server_api" | "static_bundle" | null;
}> {
  try {
    const res = await fetch("/api/pyq/catalogue", { cache: "no-cache" });
    if (res.ok) {
      const data = (await res.json()) as OfficialPyqCatalogue;
      if (data?.schema === "study-arc-cbse-pyq-catalogue") {
        return { catalogue: data, source: "server_api" };
      }
    }
  } catch {
    // Fall through to bundled static catalogue
  }

  try {
    const res = await fetch("/pyq/cbse-pyq-catalogue.json", { cache: "no-cache" });
    if (res.ok) {
      const data = (await res.json()) as OfficialPyqCatalogue;
      if (data?.schema === "study-arc-cbse-pyq-catalogue") {
        return { catalogue: data, source: "static_bundle" };
      }
    }
  } catch {
    // Offline or unavailable
  }

  return { catalogue: null, source: null };
}

export async function triggerServerPyqRefresh(): Promise<{
  ok: boolean;
  catalogue: OfficialPyqCatalogue | null;
  error?: string;
  failures?: string[];
}> {
  try {
    const res = await fetch("/api/pyq/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });
    const data = (await res.json()) as {
      anyNetworkSuccess?: boolean;
      catalogue?: OfficialPyqCatalogue | null;
      error?: string;
      failures?: string[];
    };
    if (!res.ok) {
      return {
        ok: false,
        catalogue: data.catalogue ?? null,
        error: data.error ?? `Refresh failed (HTTP ${res.status})`,
        failures: data.failures,
      };
    }
    return {
      ok: Boolean(data.anyNetworkSuccess && data.catalogue),
      catalogue: data.catalogue ?? null,
      failures: data.failures,
    };
  } catch (err) {
    return {
      ok: false,
      catalogue: null,
      error: err instanceof Error ? err.message : "Network error during PYQ refresh.",
    };
  }
}

export async function triggerSingleOfficialPdfExtraction(
  paperId: string
): Promise<{
  ok: boolean;
  paper?: PyqPaperRecord;
  questions?: QuestionRecord[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/pyq/extract-paper", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paperId }),
    });
    const data = (await res.json()) as {
      paper?: PyqPaperRecord;
      questions?: QuestionRecord[];
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error ?? `Extraction failed (HTTP ${res.status})` };
    }
    return { ok: true, paper: data.paper, questions: data.questions ?? [] };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error during PDF extraction.",
    };
  }
}
