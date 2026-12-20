import React from "react";
import { AlertCircle, CheckCircle2, FileStack, Plus, Sparkles } from "lucide-react";
import type { PyqOverviewStats } from "../../../pyq/pyqRepository";
import { TARGET_PYQ_YEARS } from "../../../pyq/officialCbseDiscovery";
import type { PyqPaperRecord, SubjectRecord } from "../../../types";
import {
  ExamTypeBadge,
  IngestionStatusBadge,
  PaperVerificationBadge,
} from "./PyqBadges";

interface PyqOverviewTabProps {
  stats: PyqOverviewStats;
  subjects: SubjectRecord[];
  papers: PyqPaperRecord[];
  onOpenPaper: (paper: PyqPaperRecord) => void;
  onSelectMatrixSlot: (
    subjectId: SubjectRecord["id"],
    year: number,
    examType: "main_board" | "compartment",
    paper?: PyqPaperRecord
  ) => void;
  onAddPaper: () => void;
  onAddQuestion: () => void;
}

export const PyqOverviewTab: React.FC<PyqOverviewTabProps> = ({
  stats,
  subjects,
  papers,
  onOpenPaper,
  onSelectMatrixSlot,
  onAddPaper,
  onAddQuestion,
}) => {
  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const boardPapers = papers.filter((p) => (p.collectionType ?? "board_pyq") === "board_pyq");
  const samplePapers = papers.filter((p) => p.collectionType === "sample_paper");
  const yearsDesc = [...TARGET_PYQ_YEARS].sort((a, b) => b - a);

  const findOfficialPaper = (
    subjectId: string,
    year: number,
    examType: "main_board" | "compartment"
  ) =>
    boardPapers.find(
      (p) =>
        p.subjectId === subjectId &&
        p.year === year &&
        (p.examType ?? "main_board") === examType &&
        p.managedBy === "official_cbse_sync"
    );

  return (
    <div className="space-y-6">
      {/* KPI Grid — strictly separated provenance buckets */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-emerald-500/30 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Official Verified PYQs</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {stats.officialVerifiedPyqs}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Verbatim text extracted from official CBSE PDFs
          </p>
        </div>

        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-amber-500/30 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>User-Entered PYQs (Unverified)</span>
            <AlertCircle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {stats.userEnteredPyqs}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Awaiting official verification
          </p>
        </div>

        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Board Paper Archives</span>
            <FileStack className="w-4 h-4 text-sky-500" />
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {boardPapers.length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {stats.mainBoardPapersCount} main · {stats.compartmentPapersCount} comptt · {samplePapers.length} SQPs ({stats.samplePaperQuestionCount} SQP Qs)
          </p>
        </div>

        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Non-PYQ Bank (Quarantined)</span>
            <Sparkles className="w-4 h-4 text-violet-500" />
          </div>
          <div className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-50 tabular-nums">
            {stats.manualPracticeCount + stats.aiGeneratedCount}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {stats.manualPracticeCount} manual · {stats.aiGeneratedCount} AI-generated
          </p>
        </div>
      </div>

      {/* Official Subject × Year Board Archive Matrix */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
              Official CBSE Class XII Coverage (2022–2026)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Regular Main Board papers (M) and Compartment papers (C) tracked
              separately from cbse.gov.in. Sample papers are never substituted.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3 font-medium">Subject</th>
                {yearsDesc.map((yr) => (
                  <th key={yr} className="py-2 px-2 font-mono font-medium text-center">
                    {yr}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {subjects.map((subj) => (
                <tr
                  key={subj.id}
                  className="border-b border-slate-100 dark:border-slate-800/60 last:border-b-0"
                >
                  <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {subj.name}
                  </td>
                  {yearsDesc.map((yr) => {
                    const main = findOfficialPaper(subj.id, yr, "main_board");
                    const comptt = findOfficialPaper(subj.id, yr, "compartment");
                    const badgeClass = (p?: PyqPaperRecord) => {
                      if (!p || p.ingestionStatus === "unavailable_or_failed") {
                        return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/30";
                      }
                      if (p.ingestionStatus === "text_extraction_completed") {
                        return "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/40";
                      }
                      if (p.ingestionStatus === "text_requires_review") {
                        return "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/40";
                      }
                      return "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/40";
                    };
                    return (
                      <td key={yr} className="py-2.5 px-2 text-center">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSelectMatrixSlot(subj.id, yr, "main_board", main)}
                            title={
                              main
                                ? `Open Main Board ${yr}: ${main.ingestionStatus ?? "confirmed"} (${main.documentFormat?.toUpperCase() ?? "PDF"})`
                                : `Main Board ${yr}: Missing / Not published`
                            }
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium hover:ring-1 hover:ring-sky-400 transition-shadow ${badgeClass(main)}`}
                          >
                            M{main ? (main.documentFormat === "pdf" ? "·PDF" : "·ZIP") : "·—"}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectMatrixSlot(subj.id, yr, "compartment", comptt)}
                            title={
                              comptt
                                ? `Open Compartment ${yr}: ${comptt.ingestionStatus ?? "confirmed"}`
                                : `Compartment ${yr}: Missing / Not published`
                            }
                            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium hover:ring-1 hover:ring-sky-400 transition-shadow ${badgeClass(comptt)}`}
                          >
                            C{comptt ? (comptt.documentFormat === "pdf" ? "·PDF" : "·ZIP") : "·—"}
                          </button>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/40 border border-emerald-500/60" />
            Text extracted & verified
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500/40 border border-sky-500/60" />
            Official archive retrieved
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/40 border border-amber-500/60" />
            Scanned / requires review
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/40 border border-rose-500/60" />
            Unavailable / missing
          </span>
        </div>
      </section>

      {/* Subject-Wise Question Distribution & Recent Papers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
                Subject-Wise Question Distribution
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Verified PYQs, unverified entries, manual practice, and AI items
                remain strictly separated
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAddPaper}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Paper</span>
              </button>
              <button
                type="button"
                onClick={onAddQuestion}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add PYQ Question</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 font-medium">Subject</th>
                  <th className="py-2 px-2 font-medium text-right">Verified</th>
                  <th className="py-2 px-2 font-medium text-right">Unverified</th>
                  <th className="py-2 px-2 font-medium text-right">Manual</th>
                  <th className="py-2 pl-2 font-medium text-right">AI-Gen</th>
                </tr>
              </thead>
              <tbody>
                {stats.subjectDistribution.map((row) => {
                  const subj = subjectById.get(row.subjectId);
                  return (
                    <tr
                      key={row.subjectId}
                      className="border-b border-slate-100 dark:border-slate-800/60 last:border-b-0"
                    >
                      <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                        {subj?.name ?? row.subjectId}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {row.officialVerified}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {row.userEnteredPyq}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {row.manualPractice}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-violet-600 dark:text-violet-400">
                        {row.aiGenerated}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
              Available Examination Years
            </h3>
            {stats.availableYears.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {stats.availableYears.map((yr) => (
                  <span
                    key={yr}
                    className="px-2.5 py-1 rounded-md font-mono text-xs bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                  >
                    {yr}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No examination years recorded yet.
              </p>
            )}
          </div>

          <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
              Recently Synced / Added Papers
            </h3>
            {stats.recentPapers.length > 0 ? (
              <div className="space-y-2">
                {stats.recentPapers.map((p) => {
                  const subj = subjectById.get(p.subjectId);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenPaper(p)}
                      className="w-full text-left p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:border-sky-500/50 transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {p.title}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {p.year}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {subj?.shortName ?? p.subjectId}
                          </span>
                          <ExamTypeBadge
                            examType={p.examType}
                            collectionType={p.collectionType}
                          />
                        </div>
                        {p.managedBy === "official_cbse_sync" && p.ingestionStatus ? (
                          <IngestionStatusBadge status={p.ingestionStatus} />
                        ) : (
                          <PaperVerificationBadge
                            status={p.verificationStatus}
                            managedBy={p.managedBy}
                          />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No papers added yet. Use Refresh Official Library to load the
                official CBSE Class XII archive.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
