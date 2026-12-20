import React, { useMemo, useState } from "react";
import {
  Download,
  Edit2,
  ExternalLink,
  FolderOpen,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import {
  deletePyqPaper,
  upsertSingleOfficialPaperToDb,
} from "../../../db/studyArcDb";
import {
  type PyqCollectionFilter,
  type PyqPaperFilterCriteria,
  extractPyqFilterOptions,
  filterPyqPapers,
  formatFileSizeBytes,
  isValidSafeUrl,
} from "../../../pyq/pyqRepository";
import { triggerSingleOfficialPdfExtraction } from "../../../pyq/pyqCatalogueClient";
import type {
  PyqIngestionStatus,
  PyqPaperRecord,
  QuestionRecord,
  QuestionVerificationStatus,
  SubjectId,
  SubjectRecord,
} from "../../../types";
import {
  ExamTypeBadge,
  IngestionStatusBadge,
  PaperVerificationBadge,
} from "./PyqBadges";

interface PyqPaperLibraryTabProps {
  subjects: SubjectRecord[];
  papers: PyqPaperRecord[];
  questions: QuestionRecord[];
  filters: PyqPaperFilterCriteria;
  onFiltersChange: (next: PyqPaperFilterCriteria) => void;
  isLoading: boolean;
  catalogueStatus: "loading" | "loaded" | "sync_required" | "error";
  onRefreshCatalogue: () => void;
  onAddPaper: () => void;
  onEditPaper: (paper: PyqPaperRecord) => void;
  onAddQuestionToPaper: (paperId: string) => void;
  onOpenPaperQuestions: (paper: PyqPaperRecord) => void;
  onNotice: (notice: string) => void;
}

export const PyqPaperLibraryTab: React.FC<PyqPaperLibraryTabProps> = ({
  subjects,
  papers,
  questions,
  filters,
  onFiltersChange,
  isLoading,
  catalogueStatus,
  onRefreshCatalogue,
  onAddPaper,
  onEditPaper,
  onAddQuestionToPaper,
  onOpenPaperQuestions,
  onNotice,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [extractingId, setExtractingId] = useState<string | null>(null);

  const subjectsById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );
  const questionCountByPaper = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (q.pyqPaperId) {
        map.set(q.pyqPaperId, (map.get(q.pyqPaperId) ?? 0) + 1);
      }
    }
    return map;
  }, [questions]);

  const filterOptions = useMemo(
    () => extractPyqFilterOptions(questions, papers),
    [questions, papers]
  );

  const filteredPapers = useMemo(
    () => filterPyqPapers(papers, filters),
    [papers, filters]
  );

  const counts = useMemo(() => {
    let main = 0;
    let comptt = 0;
    let sqp = 0;
    let user = 0;
    for (const p of papers) {
      if (p.managedBy !== "official_cbse_sync") user += 1;
      if (p.collectionType === "sample_paper") sqp += 1;
      else if (p.examType === "compartment") comptt += 1;
      else main += 1;
    }
    return { main, comptt, sqp, user, boardAll: main + comptt };
  }, [papers]);

  const resetFilters = () => {
    onFiltersChange({
      collectionFilter: "all",
      subjectId: "all",
      year: "all",
      paperSet: "all",
      verificationFilter: "all",
      ingestionStatus: "all",
      searchQuery: "",
    });
  };

  const handleDelete = async (paper: PyqPaperRecord) => {
    const { unlinkedQuestions } = await deletePyqPaper(paper.id);
    setConfirmDeleteId(null);
    onNotice(
      unlinkedQuestions > 0
        ? `Deleted paper "${paper.title}". Unlinked ${unlinkedQuestions} question(s) without deleting them or their history.`
        : `Deleted paper "${paper.title}".`
    );
  };

  const handleExtractPdf = async (paper: PyqPaperRecord) => {
    setExtractingId(paper.id);
    try {
      const res = await triggerSingleOfficialPdfExtraction(paper.id);
      if (!res.ok || !res.paper) {
        onNotice(res.error ?? "PDF extraction failed on the server.");
        return;
      }
      await upsertSingleOfficialPaperToDb(res.paper, res.questions ?? []);
      onNotice(
        res.paper.ingestionStatus === "text_extraction_completed"
          ? `Extracted ${res.questions?.length ?? 0} verbatim question(s) from "${paper.title}".`
          : res.paper.extractionNote ??
              `Updated status for "${paper.title}" — manual review required.`
      );
    } finally {
      setExtractingId(null);
    }
  };

  const activeCollection = filters.collectionFilter ?? "all";

  return (
    <div className="space-y-4">
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
              Paper Library ({filteredPapers.length} of {papers.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Main Board PYQs, Compartment papers, Official Sample Papers (SQP),
              and User-Entered records remain strictly separated.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Filters</span>
            </button>
            <button
              type="button"
              onClick={onAddPaper}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add User Paper</span>
            </button>
          </div>
        </div>

        {/* Separated collection pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: `All (${papers.length})` },
              { id: "board_all", label: `Board PYQs (${counts.boardAll})` },
              { id: "main_board", label: `Main Board (${counts.main})` },
              { id: "compartment", label: `Compartment (${counts.comptt})` },
              { id: "sample_paper", label: `Sample Papers / SQP (${counts.sqp})` },
              { id: "user_entered", label: `User-Entered (${counts.user})` },
            ] as Array<{ id: PyqCollectionFilter; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                onFiltersChange({ ...filters, collectionFilter: item.id })
              }
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                activeCollection === item.id
                  ? "bg-sky-600 text-white border-sky-600"
                  : "bg-slate-50 dark:bg-[#080D1B] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-sky-500/40"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            aria-label="Filter papers by subject"
            value={filters.subjectId ?? "all"}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                subjectId: e.target.value as SubjectId | "all",
              })
            }
            className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter papers by year"
            value={filters.year === undefined ? "all" : String(filters.year)}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                year: e.target.value === "all" ? "all" : Number(e.target.value),
              })
            }
            className="px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Examination Years</option>
            {filterOptions.years.map((yr) => (
              <option key={yr} value={String(yr)}>
                {yr}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter papers by set"
            value={filters.paperSet ?? "all"}
            onChange={(e) =>
              onFiltersChange({ ...filters, paperSet: e.target.value })
            }
            className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Paper Sets</option>
            {filterOptions.paperSets.map((setLabel) => (
              <option key={setLabel} value={setLabel}>
                {setLabel}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter papers by verification status"
            value={filters.verificationFilter ?? "all"}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                verificationFilter: e.target.value as
                  | QuestionVerificationStatus
                  | "all",
              })
            }
            className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Verification States</option>
            <option value="official_verified">Official Verified</option>
            <option value="unverified">Pending Extraction / Unverified</option>
            <option value="user_entered">User-Entered (Unverified)</option>
          </select>

          <select
            aria-label="Filter papers by ingestion status"
            value={filters.ingestionStatus ?? "all"}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                ingestionStatus: e.target.value as PyqIngestionStatus | "all",
              })
            }
            className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="all">All Retrieval States</option>
            <option value="text_extraction_completed">Text Extraction Completed</option>
            <option value="official_document_retrieved">Downloadable Archive Retrieved</option>
            <option value="text_requires_review">Requires Review / OCR</option>
            <option value="official_source_confirmed">Official Source Confirmed</option>
            <option value="unavailable_or_failed">Unavailable / Failed</option>
          </select>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.searchQuery ?? ""}
            onChange={(e) =>
              onFiltersChange({ ...filters, searchQuery: e.target.value })
            }
            placeholder="Search paper title, subject, year, paper code, series, or set..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
      </section>

      {isLoading || catalogueStatus === "loading" ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading official CBSE paper catalogue into local database…
        </div>
      ) : papers.length === 0 && (catalogueStatus === "sync_required" || catalogueStatus === "error") ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-amber-500/40 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
            {catalogueStatus === "error"
              ? "Official catalogue refresh failed and no papers are cached locally yet."
              : "Synchronization required — official CBSE catalogue has not been loaded into Dexie yet."}
          </p>
          <button
            type="button"
            onClick={onRefreshCatalogue}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Official Library</span>
          </button>
        </div>
      ) : filteredPapers.length === 0 ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No papers match the selected filters.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {papers.length} total paper record(s) exist in your local database.
            Try resetting filters or switching collections.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Filters</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredPapers.map((p) => {
            const subj = subjectsById.get(p.subjectId);
            const qCount = questionCountByPaper.get(p.id) ?? 0;
            const isOfficialManaged = p.managedBy === "official_cbse_sync";
            const safeSourceUrl =
              p.sourceUrl && isValidSafeUrl(p.sourceUrl) ? p.sourceUrl : undefined;
            const safeSchemeUrl =
              p.officialMarkingSchemeUrl && isValidSafeUrl(p.officialMarkingSchemeUrl)
                ? p.officialMarkingSchemeUrl
                : undefined;

            return (
              <article
                key={p.id}
                className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
                        {p.title}
                      </h4>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {subj?.name ?? p.subjectId} · {p.year} · {p.paperSet}
                        {p.paperCode ? ` · Code ${p.paperCode}` : ""}
                        {p.paperSeries ? ` · Series ${p.paperSeries}` : ""}
                      </p>
                    </div>
                    <ExamTypeBadge
                      examType={p.examType}
                      collectionType={p.collectionType}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <PaperVerificationBadge
                      status={p.verificationStatus}
                      managedBy={p.managedBy}
                    />
                    {p.ingestionStatus ? (
                      <IngestionStatusBadge status={p.ingestionStatus} />
                    ) : null}
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${
                        qCount > 0
                          ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                          : "bg-slate-500/10 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {qCount > 0
                        ? `${qCount} question(s) ready for practice`
                        : "Downloadable only — questions not extracted"}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-xs">
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Academic Yr</dt>
                      <dd className="font-mono text-slate-800 dark:text-slate-200">
                        {p.academicYear}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Marks / Time</dt>
                      <dd className="font-mono text-slate-800 dark:text-slate-200">
                        {p.totalMarks ?? "—"} / {p.durationMinutes ? `${p.durationMinutes}m` : "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Format / Size</dt>
                      <dd className="font-mono text-slate-800 dark:text-slate-200">
                        {p.documentFormat ? p.documentFormat.toUpperCase() : "Record"}
                        {p.contentLengthBytes ? ` · ${formatFileSizeBytes(p.contentLengthBytes)}` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Questions</dt>
                      <dd className="font-mono text-slate-800 dark:text-slate-200">
                        {qCount}
                        {p.pageCount ? ` (${p.pageCount}p)` : ""}
                        {p.discoveredPdfCount && p.discoveredPdfCount > 1
                          ? ` · ${p.extractedSetCount ?? 0}/${p.discoveredPdfCount} sets`
                          : ""}
                      </dd>
                    </div>
                  </dl>

                  {p.extractionNote ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800 rounded-lg px-2.5 py-1.5">
                      {p.extractionNote}
                    </p>
                  ) : p.sourceNote ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {p.sourceNote}
                    </p>
                  ) : null}

                  {p.fingerprint ? (
                    <p className="text-[10px] font-mono text-slate-400 truncate">
                      Fingerprint: {p.fingerprint.slice(0, 20)}…
                      {p.retrievedAt ? ` · Checked ${p.retrievedAt.slice(0, 10)}` : ""}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap gap-3 text-[11px]">
                    {safeSourceUrl ? (
                      <a
                        href={safeSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        {p.documentFormat === "zip" ? (
                          <Download className="w-3 h-3" />
                        ) : (
                          <ExternalLink className="w-3 h-3" />
                        )}
                        <span>
                          {p.documentFormat === "zip"
                            ? "Download Official ZIP"
                            : "Open Official PDF"}
                        </span>
                      </a>
                    ) : (
                      <span className="text-slate-400">Source URL unavailable</span>
                    )}
                    {safeSchemeUrl ? (
                      <a
                        href={safeSchemeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Official Marking Scheme</span>
                      </a>
                    ) : (
                      <span className="text-slate-400">
                        Marking scheme unavailable
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenPaperQuestions(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Open Questions ({qCount})</span>
                    </button>

                    {isOfficialManaged &&
                    (p.documentFormat === "pdf" || p.documentFormat === "zip") ? (
                      <button
                        type="button"
                        disabled={extractingId === p.id}
                        onClick={() => handleExtractPdf(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/10 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${extractingId === p.id ? "animate-spin" : ""}`}
                        />
                        <span>
                          {extractingId === p.id
                            ? "Extracting…"
                            : p.documentFormat === "zip"
                              ? qCount > 0
                                ? "Re-Extract ZIP"
                                : "Extract ZIP"
                              : "Re-Extract PDF"}
                        </span>
                      </button>
                    ) : null}

                    {!isOfficialManaged ? (
                      <button
                        type="button"
                        onClick={() => onAddQuestionToPaper(p.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Q</span>
                      </button>
                    ) : null}
                  </div>

                  {!isOfficialManaged ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditPaper(p)}
                        aria-label={`Edit ${p.title}`}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-sky-500"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === p.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            className="px-2 py-1 text-[11px] rounded bg-rose-600 text-white font-medium"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(p.id)}
                          aria-label={`Delete ${p.title}`}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[10px] font-mono text-slate-400">
                      Official Archive (Read-only)
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
