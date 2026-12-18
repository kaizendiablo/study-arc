import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  GitBranch,
  Globe,
  History,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
} from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterIdMappingRecord,
  ChapterRecord,
  CurriculumChangeItem,
  CurriculumMetaRecord,
  CurriculumUpdateHistoryRecord,
  SourceFetchState,
  SubjectId,
  SubjectRecord,
} from "../types";
import {
  approveCurriculumUpdate,
  rejectCurriculumUpdate,
} from "../db/studyArcDb";
import {
  DEFAULT_MANIFEST_PATH,
  getConfiguredManifestUrl,
  setConfiguredManifestUrl,
} from "../curriculum/manifestClient";
import { CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27 } from "../curriculum/sourceRegistry";
import { getSubjectVisualTheme } from "../utils/subjectTheme";

interface CurriculumIntelligenceViewProps {
  meta: CurriculumMetaRecord;
  sources: SourceFetchState[];
  pendingUpdates: CurriculumChangeItem[];
  updateHistory: CurriculumUpdateHistoryRecord[];
  chapterMappings: ChapterIdMappingRecord[];
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  isRefreshing: boolean;
  refreshNotice: { type: "success" | "warning" | "error"; message: string } | null;
  onRefreshNow: () => Promise<void>;
  onOpenSyllabusSubject: (subjectId: SubjectId) => void;
}

function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function connectionBadge(status: CurriculumMetaRecord["connectionStatus"]) {
  switch (status) {
    case "connected":
      return {
        label: "Connected · Official Source Verified",
        icon: ShieldCheck,
        cls: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30",
      };
    case "offline":
      return {
        label: "Offline · Using Cached Curriculum",
        icon: WifiOff,
        cls: "text-amber-700 dark:text-amber-400 bg-amber-500/10 border-amber-500/30",
      };
    case "error":
      return {
        label: "Verification Error · Check Feed",
        icon: ShieldAlert,
        cls: "text-rose-700 dark:text-rose-400 bg-rose-500/10 border-rose-500/30",
      };
    default:
      return {
        label: "Not Checked Yet",
        icon: Clock,
        cls: "text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-500/25",
      };
  }
}

export const CurriculumIntelligenceView: React.FC<CurriculumIntelligenceViewProps> = ({
  meta,
  sources,
  pendingUpdates,
  updateHistory,
  chapterMappings,
  subjects,
  chapters,
  isRefreshing,
  refreshNotice,
  onRefreshNow,
  onOpenSyllabusSubject,
}) => {
  const [manifestInput, setManifestInput] = useState<string>(() =>
    getConfiguredManifestUrl()
  );
  const [manifestSavedNotice, setManifestSavedNotice] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<
    "all" | "applied" | "awaiting_approval" | "rejected"
  >("all");
  const [busyChangeId, setBusyChangeId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const badge = connectionBadge(meta.connectionStatus);
  const BadgeIcon = badge.icon;

  const subjectCounts = useMemo(() => {
    const map = new Map<SubjectId, { official: number; placeholder: number; archived: number }>();
    for (const s of subjects) {
      map.set(s.id, { official: 0, placeholder: 0, archived: 0 });
    }
    for (const ch of chapters) {
      const entry = map.get(ch.subjectId);
      if (!entry) continue;
      if (ch.archived) entry.archived += 1;
      else if (ch.originType === "official_cbse") entry.official += 1;
      else if (ch.isPlaceholder) entry.placeholder += 1;
    }
    return map;
  }, [subjects, chapters]);

  const subjectSources = useMemo(
    () =>
      sources.filter(
        (s) => s.subjectId && s.sourceType === "subject_syllabus_pdf"
      ),
    [sources]
  );

  const portalSources = useMemo(
    () =>
      sources.filter(
        (s) => !s.subjectId || s.sourceType !== "subject_syllabus_pdf"
      ),
    [sources]
  );

  const filteredHistory = useMemo(() => {
    const sorted = [...updateHistory].sort((a, b) =>
      b.recordedAt.localeCompare(a.recordedAt)
    );
    if (historyFilter === "all") return sorted;
    return sorted.filter((h) => h.status === historyFilter);
  }, [updateHistory, historyFilter]);

  const handleSaveManifestUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolved = setConfiguredManifestUrl(manifestInput);
    setManifestInput(resolved);
    setManifestSavedNotice(`Saved manifest source: ${resolved}`);
    await onRefreshNow();
  };

  const handleResetManifestUrl = async () => {
    const resolved = setConfiguredManifestUrl(null);
    setManifestInput(resolved);
    setManifestSavedNotice(`Restored default feed: ${DEFAULT_MANIFEST_PATH}`);
    await onRefreshNow();
  };

  const handleApprove = async (changeId: string) => {
    setBusyChangeId(changeId);
    setActionBanner(null);
    try {
      const res = await approveCurriculumUpdate(changeId);
      setActionBanner(res.detail);
    } finally {
      setBusyChangeId(null);
    }
  };

  const handleReject = async (changeId: string) => {
    setBusyChangeId(changeId);
    setActionBanner(null);
    try {
      await rejectCurriculumUpdate(changeId);
      setActionBanner("Change rejected and recorded in Curriculum Audit History.");
    } finally {
      setBusyChangeId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Connection Status */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border ${badge.cls}`}
              >
                <BadgeIcon className="w-3.5 h-3.5" />
                <span>{badge.label}</span>
              </span>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {meta.academicYear}
              </span>
            </div>

            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
              CBSE Curriculum Intelligence & Verification
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Monitors official CBSE Senior Secondary documents from{" "}
              <span className="font-mono text-slate-800 dark:text-slate-200">
                cbseacademic.nic.in
              </span>{" "}
              via cryptographic hash comparison, structural diffing, and safe local IndexedDB synchronization without ever deleting user mastery or XP.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isRefreshing}
              onClick={() => void onRefreshNow()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Checking CBSE..." : "Refresh Now"}</span>
            </button>

            <a
              href={CBSE_PRIMARY_CURRICULUM_PORTAL_2026_27}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>View Official Source</span>
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
          </div>
        </div>

        {/* Version & Schedule Telemetry */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Local Curriculum Version
            </div>
            <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 mt-1 truncate">
              {meta.localCurriculumVersion ?? "Placeholder baseline"}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Latest Manifest Version
            </div>
            <div className="font-mono tabular-nums text-xs font-semibold text-sky-700 dark:text-sky-400 mt-1 truncate">
              {meta.latestAvailableVersion ?? "Not fetched"}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Last Checked
            </div>
            <div className="font-mono tabular-nums text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
              {formatTimestamp(meta.lastCheckedAt)}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Next Scheduled Check
            </div>
            <div className="font-mono tabular-nums text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
              {formatTimestamp(meta.nextScheduledCheckAt)}
            </div>
          </div>
        </div>

        {/* Notices / Honest Offline Warnings */}
        {refreshNotice ? (
          <div
            className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs ${
              refreshNotice.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200"
                : refreshNotice.type === "warning"
                  ? "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200"
                  : "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200"
            }`}
          >
            {refreshNotice.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{refreshNotice.message}</span>
          </div>
        ) : null}

        {meta.lastError && !refreshNotice ? (
          <div className="p-3.5 rounded-xl border bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 flex items-start gap-2.5 text-xs">
            <WifiOff className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              Last check note: {meta.lastError}. Your cached local syllabus, XP, and study plans remain safely intact.
            </span>
          </div>
        ) : null}

        {actionBanner ? (
          <div className="p-3.5 rounded-xl border bg-sky-50 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/60 text-sky-900 dark:text-sky-200 flex items-center justify-between gap-2 text-xs">
            <span>{actionBanner}</span>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Dismiss banner"
              className="p-1 opacity-70 hover:opacity-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}

        {/* Configurable Manifest Feed URL */}
        <form
          onSubmit={handleSaveManifestUrl}
          className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1">
            <label
              htmlFor="manifest-url-input"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              Verified Curriculum Manifest URL (supports ETag / If-None-Match conditional caching)
            </label>
            <input
              id="manifest-url-input"
              type="text"
              value={manifestInput}
              onChange={(e) => setManifestInput(e.target.value)}
              placeholder="/curriculum/cbse-manifest.json"
              className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              Save & Check
            </button>
            {manifestInput !== DEFAULT_MANIFEST_PATH ? (
              <button
                type="button"
                onClick={handleResetManifestUrl}
                className="px-3 py-2 text-xs font-medium rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 whitespace-nowrap"
              >
                Reset Default
              </button>
            ) : null}
          </div>
        </form>
        {manifestSavedNotice ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            {manifestSavedNotice}
          </p>
        ) : null}
      </section>

      {/* Provenance & Trust Boundary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 space-y-1">
          <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Official CBSE
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Extracted directly from cbseacademic.nic.in PDFs with SHA-256 hash & page citations.
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 space-y-1">
          <div className="text-xs font-semibold text-sky-700 dark:text-sky-400">
            Internal Structured
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Prerequisite graphs & diagnostic rules derived transparently from chapter structure.
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 space-y-1">
          <div className="text-xs font-semibold text-violet-700 dark:text-violet-400">
            AI Supplementary
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Question Forge & AI Tutor explanations—never substituted for official CBSE syllabus rules.
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 space-y-1">
          <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            User Added
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Custom chapters and personal notes you created; preserved untouched across official updates.
          </p>
        </div>
      </section>

      {/* Category B Pending Approval Queue */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Pending Approval Queue (Category B)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Chapter renames, deletions/removals, and lower-confidence PDF changes always wait for your review.
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs font-semibold text-amber-700 dark:text-amber-400">
            {pendingUpdates.length} awaiting approval
          </span>
        </div>

        {pendingUpdates.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            No pending Category B curriculum approvals right now.
          </div>
        ) : (
          <div className="space-y-3">
            {pendingUpdates.map((item) => {
              const isBusy = busyChangeId === item.id;
              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-amber-300/60 dark:border-amber-500/35 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                        <span className="text-amber-700 dark:text-amber-400 font-semibold">
                          Category {item.category} · {item.changeType.replace(/_/g, " ")}
                        </span>
                        <span>·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          Confidence {Math.round(item.confidenceLevel * 100)}% ({item.confidenceLabel})
                        </span>
                        <span>·</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {item.pageReference}
                        </span>
                      </div>
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.affectedChapterTitle}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {item.explanation}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleApprove(item.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve & Apply</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(item.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-1">
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-[#0D1426]/90 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[10px] uppercase tracking-wide text-slate-400">
                        Previous Value
                      </div>
                      <div className="text-slate-700 dark:text-slate-300 mt-0.5 break-words">
                        {item.oldValue}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white/80 dark:bg-[#0D1426]/90 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[10px] uppercase tracking-wide text-sky-500">
                        Incoming Official CBSE Value
                      </div>
                      <div className="text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                        {item.newValue}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Subject-by-Subject Monitoring Grid */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Subject Source Monitoring (All 6 Class 12 Subjects)
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {subjectSources.length} PDFs tracked
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {subjectSources.map((src) => {
            const subjId = src.subjectId as SubjectId;
            const subj = getSubjectById(subjId, subjects);
            const theme = getSubjectVisualTheme(subjId);
            const counts = subjectCounts.get(subjId) ?? {
              official: 0,
              placeholder: 0,
              archived: 0,
            };

            return (
              <div
                key={src.sourceId}
                className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`font-semibold ${theme.textClass}`}>
                      {subj.name} ({subj.code})
                    </span>
                    <span
                      className={`font-mono text-[11px] font-medium ${
                        src.status === "verified" || src.status === "unchanged"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : src.status === "failed"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {src.status.toUpperCase()}
                      {src.httpStatus ? ` (${src.httpStatus})` : ""}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums space-y-1">
                    <div>
                      Chapters: {counts.official} official CBSE
                      {counts.placeholder > 0 ? ` · ${counts.placeholder} placeholder` : ""}
                      {counts.archived > 0 ? ` · ${counts.archived} archived` : ""}
                    </div>
                    <div>
                      Document Hash:{" "}
                      {src.sha256 ? src.sha256.slice(0, 14) : "Not yet hashed"}
                      {src.pageCount ? ` · ${src.pageCount} pp` : ""}
                    </div>
                  </div>

                  {src.errorMessage ? (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400">
                      {src.errorMessage}
                    </p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-sky-600 dark:hover:text-sky-400"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Official PDF</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>

                  <button
                    type="button"
                    onClick={() => onOpenSyllabusSubject(subjId)}
                    className="inline-flex items-center gap-1 font-medium text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    <span>Open Chapters</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Official Portals & Circulars Registry */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-3">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Registered Official CBSE Portals, Circulars & Modified Reference Documents
        </h3>
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-xs">
          {portalSources.map((src) => (
            <div
              key={src.sourceId}
              className="py-2.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                  {src.name}
                </div>
                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {src.url}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  {src.status}
                  {src.httpStatus ? ` (${src.httpStatus})` : ""}
                </span>
                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                >
                  <span>Open</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Update Audit History & Chapter ID Mappings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Curriculum Update Audit History
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800 rounded-lg">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "applied", label: "Applied" },
                  { id: "awaiting_approval", label: "Pending" },
                  { id: "rejected", label: "Rejected" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHistoryFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    historyFilter === tab.id
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No curriculum sync events recorded under this filter yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 max-h-[380px] overflow-y-auto pr-1">
              {filteredHistory.slice(0, 40).map((entry) => (
                <div
                  key={entry.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-start justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                      <span
                        className={
                          entry.status === "applied"
                            ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                            : entry.status === "rejected"
                              ? "text-rose-600 dark:text-rose-400 font-semibold"
                              : "text-amber-600 dark:text-amber-400 font-semibold"
                        }
                      >
                        Cat {entry.category} · {entry.status}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {entry.changeType.replace(/_/g, " ")} ({entry.pageReference})
                      </span>
                    </div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {entry.summary}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {entry.oldValue} → {entry.newValue}
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400 shrink-0">
                    {formatTimestamp(entry.recordedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Chapter ID Mappings
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Preserves study sessions, XP, and mistake history seamlessly whenever CBSE renames or restructures a chapter.
          </p>

          {chapterMappings.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
              No renamed chapter mappings recorded yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {chapterMappings.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 text-xs space-y-1"
                >
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {m.oldTitle} → {m.newTitle}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {m.oldChapterId} ↦ {m.canonicalKey}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
