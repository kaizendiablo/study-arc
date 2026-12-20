import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { usePyqCentreData } from "../../../hooks/useExamScopedQueries";
import { syncOfficialPyqCatalogueToDb } from "../../../db/studyArcDb";
import {
  fetchStoredOfficialPyqCatalogue,
  loadPyqSyncMeta,
  savePyqSyncMeta,
  triggerServerPyqRefresh,
  type PyqSyncClientMeta,
} from "../../../pyq/pyqCatalogueClient";
import {
  type PyqFilterCriteria,
  type PyqPaperFilterCriteria,
  buildPyqOverviewStats,
} from "../../../pyq/pyqRepository";
import type {
  AssessmentResultRecord,
  ChapterRecord,
  PyqPaperRecord,
  QuestionRecord,
  SubjectId,
  SubjectRecord,
} from "../../../types";
import { PyqBrowserTab } from "./PyqBrowserTab";
import { PyqOverviewTab } from "./PyqOverviewTab";
import { PyqPaperLibraryTab } from "./PyqPaperLibraryTab";
import { PyqPaperModal } from "./PyqPaperModal";
import { PyqPracticeTab } from "./PyqPracticeTab";
import { PyqQuestionModal } from "./PyqQuestionModal";

type PyqSubTab = "overview" | "browser" | "papers" | "practice";
type CatalogueSyncStatus = "loading" | "loaded" | "sync_required" | "error";

interface PyqCentreViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  assessmentResults: AssessmentResultRecord[];
}

export const PyqCentreView: React.FC<PyqCentreViewProps> = ({
  subjects,
  chapters,
  assessmentResults,
}) => {
  const { papers, questions, isLoaded } = usePyqCentreData();
  const [subTab, setSubTab] = useState<PyqSubTab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [syncMeta, setSyncMeta] = useState<PyqSyncClientMeta>(() => loadPyqSyncMeta());
  const [catalogueStatus, setCatalogueStatus] = useState<CatalogueSyncStatus>("loading");
  const [isSyncing, setIsSyncing] = useState(false);
  const didInitialImportRef = useRef(false);

  const [paperFilters, setPaperFilters] = useState<PyqPaperFilterCriteria>({
    collectionFilter: "all",
    subjectId: "all",
    year: "all",
    paperSet: "all",
    verificationFilter: "all",
    ingestionStatus: "all",
    searchQuery: "",
  });

  const [browserFilters, setBrowserFilters] = useState<PyqFilterCriteria>({
    subjectId: "all",
    chapterId: "all",
    year: "all",
    collectionFilter: "all",
    paperSet: "all",
    paperId: "all",
    marks: "all",
    difficulty: "all",
    category: "all",
    verificationFilter: "all",
    searchQuery: "",
  });

  const [paperModalState, setPaperModalState] = useState<{
    open: boolean;
    editing: PyqPaperRecord | null;
  }>({ open: false, editing: null });

  const [questionModalState, setQuestionModalState] = useState<{
    open: boolean;
    initialPaperId?: string;
    editing: QuestionRecord | null;
  }>({ open: false, editing: null });

  const runInitialCataloguePreload = useCallback(async () => {
    setCatalogueStatus("loading");
    const { catalogue, source } = await fetchStoredOfficialPyqCatalogue();
    if (!catalogue) {
      setCatalogueStatus("sync_required");
      return;
    }
    try {
      const res = await syncOfficialPyqCatalogueToDb(catalogue);
      const nextMeta: PyqSyncClientMeta = {
        lastSyncedAt: catalogue.lastSuccessfulSyncAt ?? new Date().toISOString(),
        catalogueGeneratedAt: catalogue.generatedAt,
        source,
        lastError: null,
      };
      savePyqSyncMeta(nextMeta);
      setSyncMeta(nextMeta);
      setCatalogueStatus("loaded");
      if (res.papersAdded > 0 || res.questionsAdded > 0) {
        setNotice(
          `Loaded ${res.papersAdded} official CBSE paper archive(s) and ${res.questionsAdded} verbatim extracted question(s).`
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to import catalogue into Dexie.";
      setSyncMeta((prev) => ({ ...prev, lastError: message }));
      setCatalogueStatus("error");
    }
  }, []);

  // Automatic initial catalogue preload (idempotent, local-first, preserves user records).
  useEffect(() => {
    if (didInitialImportRef.current) return;
    didInitialImportRef.current = true;
    void runInitialCataloguePreload();
  }, [runInitialCataloguePreload]);

  const handleManualRefresh = async () => {
    setIsSyncing(true);
    try {
      const res = await triggerServerPyqRefresh();
      if (res.catalogue) {
        const dbRes = await syncOfficialPyqCatalogueToDb(res.catalogue);
        const nextMeta: PyqSyncClientMeta = {
          lastSyncedAt: res.catalogue.lastSuccessfulSyncAt ?? new Date().toISOString(),
          catalogueGeneratedAt: res.catalogue.generatedAt,
          source: "server_api",
          lastError: res.ok ? null : res.error ?? null,
        };
        savePyqSyncMeta(nextMeta);
        setSyncMeta(nextMeta);
        setCatalogueStatus(res.ok ? "loaded" : "error");
        setNotice(
          res.ok
            ? `Official CBSE library refreshed: +${dbRes.papersAdded} new / ${dbRes.papersUpdated} updated paper(s), +${dbRes.questionsAdded} new / ${dbRes.questionsUpdated} updated question(s).`
            : `${res.error ?? "Refresh had errors."} Existing records were preserved.`
        );
      } else {
        const message = res.error ?? "Unable to reach official CBSE portals.";
        const nextMeta: PyqSyncClientMeta = { ...syncMeta, lastError: message };
        savePyqSyncMeta(nextMeta);
        setSyncMeta(nextMeta);
        setCatalogueStatus("error");
        setNotice(`${message} Existing local data was preserved.`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  const stats = useMemo(
    () =>
      buildPyqOverviewStats(
        questions,
        papers,
        subjects.map((s) => s.id)
      ),
    [questions, papers, subjects]
  );

  const openPaperQuestions = (paper: PyqPaperRecord) => {
    const isSqp = paper.collectionType === "sample_paper";
    setBrowserFilters({
      subjectId: paper.subjectId,
      chapterId: "all",
      year: paper.year,
      collectionFilter: isSqp
        ? "sample_paper"
        : paper.examType === "compartment"
          ? "compartment"
          : "main_board",
      paperSet: paper.paperSet,
      paperId: paper.id,
      marks: "all",
      difficulty: "all",
      category: "all",
      verificationFilter: "all",
      searchQuery: "",
    });
    setSubTab("browser");
  };

  const openPaperInLibrary = (paper: PyqPaperRecord) => {
    setPaperFilters({
      collectionFilter:
        paper.collectionType === "sample_paper"
          ? "sample_paper"
          : paper.examType === "compartment"
            ? "compartment"
            : "main_board",
      subjectId: paper.subjectId,
      year: paper.year,
      paperSet: "all",
      verificationFilter: "all",
      ingestionStatus: "all",
      searchQuery: "",
    });
    setSubTab("papers");
  };

  const handleSelectMatrixSlot = (
    subjectId: SubjectId,
    year: number,
    examType: "main_board" | "compartment",
    paper?: PyqPaperRecord
  ) => {
    const linkedCount = paper
      ? questions.filter((q) => q.pyqPaperId === paper.id).length
      : 0;
    if (paper && linkedCount > 0) {
      openPaperQuestions(paper);
      return;
    }
    setPaperFilters({
      collectionFilter: examType,
      subjectId,
      year,
      paperSet: "all",
      verificationFilter: "all",
      ingestionStatus: "all",
      searchQuery: "",
    });
    setSubTab("papers");
  };

  const formattedLastSync = syncMeta.lastSyncedAt
    ? new Date(syncMeta.lastSyncedAt).toLocaleString()
    : "Not synced yet";

  const statusBadge =
    catalogueStatus === "loading"
      ? {
          label: "Loading catalogue…",
          cls: "bg-sky-500/12 border-sky-500/40 text-sky-700 dark:text-sky-300",
        }
      : catalogueStatus === "loaded"
        ? {
            label: `Catalogue loaded (${stats.boardPapersCount} board · ${stats.samplePapersCount} SQP)`,
            cls: "bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
          }
        : catalogueStatus === "sync_required"
          ? {
              label: "Synchronization required",
              cls: "bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300",
            }
          : {
              label: "Refresh failed (local data kept)",
              cls: "bg-rose-500/12 border-rose-500/40 text-rose-700 dark:text-rose-300",
            };

  return (
    <div className="space-y-6">
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Verified PYQ Centre
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Official CBSE Class XII archive (2022–2026) and user-managed
              previous-year questions with strict separation from AI, manual
              practice, and sample paper banks
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800 rounded-lg self-start sm:self-auto overflow-x-auto">
            {(
              [
                { id: "overview", label: "Overview" },
                { id: "browser", label: "Question Browser" },
                { id: "papers", label: `Paper Library (${papers.length})` },
                { id: "practice", label: "Practice Mode" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subTab === tab.id
                    ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Official Library Sync Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200/80 dark:border-slate-800 text-xs">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-200">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
              <span>
                <span className="font-medium">Last Sync:</span>{" "}
                <span className="font-mono">{formattedLastSync}</span>
              </span>
              {syncMeta.source ? (
                <span className="text-slate-400">
                  ({syncMeta.source === "server_api" ? "Live Server Catalogue" : "Bundled Catalogue"})
                </span>
              ) : null}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Source: cbse.gov.in (Main & Compartment PYQs) & cbseacademic.nic.in
              (Separate SQPs). Scheduled background cron is unavailable in this
              deployment — use manual refresh to check for newly published papers.
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{isSyncing ? "Refreshing Official Archive…" : "Refresh Official Library"}</span>
          </button>
        </div>

        {syncMeta.lastError ? (
          <div className="px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200">
            Last sync warning: {syncMeta.lastError}
          </div>
        ) : null}

        {notice ? (
          <div className="px-3 py-2 rounded-lg bg-sky-500/10 border border-sky-500/30 text-xs text-sky-800 dark:text-sky-200 flex items-center justify-between gap-2">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[11px] font-medium hover:underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}
      </section>

      {subTab === "overview" ? (
        <PyqOverviewTab
          stats={stats}
          subjects={subjects}
          papers={papers}
          onOpenPaper={(paper) => {
            const linkedCount = questions.filter((q) => q.pyqPaperId === paper.id).length;
            if (linkedCount > 0) openPaperQuestions(paper);
            else openPaperInLibrary(paper);
          }}
          onSelectMatrixSlot={handleSelectMatrixSlot}
          onAddPaper={() => setPaperModalState({ open: true, editing: null })}
          onAddQuestion={() =>
            setQuestionModalState({ open: true, editing: null })
          }
        />
      ) : null}

      {subTab === "browser" ? (
        <PyqBrowserTab
          subjects={subjects}
          chapters={chapters}
          papers={papers}
          questions={questions}
          filters={browserFilters}
          onFiltersChange={setBrowserFilters}
          isLoading={!isLoaded}
          onOpenPaperInLibrary={openPaperInLibrary}
          onAddQuestion={(paperId) =>
            setQuestionModalState({
              open: true,
              initialPaperId: paperId,
              editing: null,
            })
          }
          onEditQuestion={(q) =>
            setQuestionModalState({ open: true, editing: q })
          }
          onNotice={setNotice}
        />
      ) : null}

      {subTab === "papers" ? (
        <PyqPaperLibraryTab
          subjects={subjects}
          papers={papers}
          questions={questions}
          filters={paperFilters}
          onFiltersChange={setPaperFilters}
          isLoading={!isLoaded}
          catalogueStatus={catalogueStatus}
          onRefreshCatalogue={handleManualRefresh}
          onAddPaper={() => setPaperModalState({ open: true, editing: null })}
          onEditPaper={(p) => setPaperModalState({ open: true, editing: p })}
          onAddQuestionToPaper={(paperId) =>
            setQuestionModalState({
              open: true,
              initialPaperId: paperId,
              editing: null,
            })
          }
          onOpenPaperQuestions={openPaperQuestions}
          onNotice={setNotice}
        />
      ) : null}

      {subTab === "practice" ? (
        <PyqPracticeTab
          subjects={subjects}
          chapters={chapters}
          papers={papers}
          questions={questions}
          assessmentResults={assessmentResults}
        />
      ) : null}

      {paperModalState.open ? (
        <PyqPaperModal
          subjects={subjects}
          editingPaper={paperModalState.editing}
          onClose={() => setPaperModalState({ open: false, editing: null })}
          onSaved={setNotice}
        />
      ) : null}

      {questionModalState.open ? (
        <PyqQuestionModal
          subjects={subjects}
          chapters={chapters}
          papers={papers}
          initialPaperId={questionModalState.initialPaperId}
          editingQuestion={questionModalState.editing}
          onClose={() => setQuestionModalState({ open: false, editing: null })}
          onSaved={setNotice}
        />
      ) : null}
    </div>
  );
};
