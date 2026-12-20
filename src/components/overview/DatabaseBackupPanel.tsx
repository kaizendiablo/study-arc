import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import {
  type CompleteResetResult,
  exportBackupData,
  importBackupData,
  resetDatabaseToCleanPlaceholders,
  validateBackupPayload,
} from "../../db/studyArcDb";
import type { ProgressRecord, UserPreferences } from "../../types";
import { getTodayIso } from "../../utils/gamification";

interface DatabaseBackupPanelProps {
  progress: ProgressRecord;
  preferences: UserPreferences;
  chapterCount: number;
  taskCount: number;
  revisionCount: number;
  sessionCount: number;
  onPreferencesRestored: (prefs: UserPreferences) => void;
  onResetApplication?: () => Promise<CompleteResetResult>;
}

export const DatabaseBackupPanel: React.FC<DatabaseBackupPanelProps> = ({
  progress,
  preferences,
  chapterCount,
  taskCount,
  revisionCount,
  sessionCount,
  onPreferencesRestored,
  onResetApplication,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetModalError, setResetModalError] = useState<string | null>(null);
  const resettingRef = useRef(false);

  useEffect(() => {
    if (!confirmReset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !resettingRef.current) {
        setResetModalError(null);
        setConfirmReset(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmReset]);

  const handleExportJson = async () => {
    try {
      const backup = await exportBackupData(preferences);
      const blob = new Blob([JSON.stringify(backup, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `study-arc-backup-${getTodayIso()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        type: "success",
        message: `Exported ${backup.data.chapters.length} chapters, ${backup.data.studyTasks?.length ?? 0} tasks, ${backup.data.revisionItems?.length ?? 0} revisions, and ${backup.data.studySessions.length} sessions.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to export backup JSON.",
      });
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const validation = validateBackupPayload(parsed);
      if (!validation.valid) {
        setBackupFeedback({ type: "error", message: validation.error });
        return;
      }

      const restoredPrefs = await importBackupData(validation.backup);
      onPreferencesRestored(restoredPrefs);
      setBackupFeedback({
        type: "success",
        message: `Restored ${validation.backup.data.chapters.length} chapters, ${validation.backup.data.studyTasks?.length ?? 0} tasks, ${validation.backup.data.revisionItems?.length ?? 0} revisions, and ${validation.backup.data.progress.xp} XP.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: "error",
        message:
          err instanceof Error
            ? `Invalid backup file: ${err.message}`
            : "Could not parse backup JSON.",
      });
    }
  };

  const handleResetDatabase = async () => {
    if (resettingRef.current) return;
    resettingRef.current = true;
    setIsResetting(true);
    setResetModalError(null);
    setBackupFeedback(null);

    try {
      if (onResetApplication) {
        await onResetApplication();
        setConfirmReset(false);
      } else {
        const result = await resetDatabaseToCleanPlaceholders();
        onPreferencesRestored(result.defaultPreferences);
        setConfirmReset(false);
        setBackupFeedback({
          type: "success",
          message:
            result.preservedOfficialChaptersCount > 0
              ? `Complete reset finished: cleared all personal records (0 XP) and preserved ${result.preservedOfficialChaptersCount} verified official CBSE chapters.`
              : `Complete reset finished: cleared all personal records (0 XP) and restored ${result.restoredChaptersCount} clean starter chapters.`,
        });
      }
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : "Failed to reset database.";
      setResetModalError(errorMessage);
      setBackupFeedback({
        type: "error",
        message: `Reset did not complete: ${errorMessage}`,
      });
    } finally {
      resettingRef.current = false;
      setIsResetting(false);
    }
  };

  return (
    <>
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-sky-600 dark:text-sky-400 mt-0.5 shrink-0" />
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Local Study Database & Backup
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Stored offline in IndexedDB (Dexie schema v
                {progress.schemaVersion}) ·{" "}
                <span className="font-mono tabular-nums">
                  {chapterCount} chapters · {taskCount} tasks · {revisionCount}{" "}
                  revisions · {sessionCount} sessions
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON Backup</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>

            <button
              type="button"
              disabled={isResetting}
              onClick={() => {
                setResetModalError(null);
                setConfirmReset(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset DB</span>
            </button>
          </div>
        </div>

        {backupFeedback ? (
          <div
            className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
              backupFeedback.type === "success"
                ? "bg-sky-50 dark:bg-sky-950/35 border-sky-200 dark:border-sky-800/70 text-sky-900 dark:text-sky-200"
                : "bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200"
            }`}
          >
            {backupFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{backupFeedback.message}</span>
          </div>
        ) : null}
      </section>

      {/* Reset Database Confirmation Modal (portaled to body so it always centers in viewport) */}
      {confirmReset && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-db-title"
              className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto bg-slate-950/70 backdrop-blur-xs"
              onClick={() => {
                if (!isResetting) {
                  setResetModalError(null);
                  setConfirmReset(false);
                }
              }}
            >
              <div
                className="animate-modal-enter w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700/90 p-6 space-y-4 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4
                      id="reset-db-title"
                      className="font-display text-base font-semibold text-slate-900 dark:text-slate-50"
                    >
                      Complete Application Reset
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                      This permanently clears all personal data and returns
                      Study Arc to its clean first-launch state: XP, XP ledger,
                      study sessions, streaks, planner tasks, revisions,
                      assessments, attempts, mistakes, bookmarks, availability
                      profiles, commitments, daily overrides, generated
                      schedules, progression history, curriculum sync history,
                      custom chapters/questions, and saved preferences.
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                      Verified official CBSE curriculum chapters and source
                      metadata are preserved cleanly with all progress and notes
                      reset to zero. Export a JSON backup first if you want to
                      keep your records.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isResetting}
                    onClick={() => {
                      setResetModalError(null);
                      setConfirmReset(false);
                    }}
                    aria-label="Close confirmation dialog"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {resetModalError ? (
                  <div
                    role="alert"
                    className="p-3 rounded-xl border bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 flex items-start gap-2 text-xs"
                  >
                    <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>Reset failed: {resetModalError}</span>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isResetting}
                    onClick={handleExportJson}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-sky-200 dark:border-sky-800/70 text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Backup First</span>
                  </button>

                  <div className="flex items-center gap-2 ml-auto">
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={() => {
                        setResetModalError(null);
                        setConfirmReset(false);
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isResetting}
                      onClick={handleResetDatabase}
                      className="px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-500 text-white active:scale-[0.98] transition-all whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isResetting ? "Resetting..." : "Confirm Reset"}
                    </button>
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
};
