import React, { useMemo, useState } from "react";
import {
  Download,
  Edit2,
  ExternalLink,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import {
  type PyqCollectionFilter,
  type PyqFilterCriteria,
  type PyqProvenanceTier,
  classifyQuestionProvenance,
  extractPyqFilterOptions,
  filterPyqPapers,
  filterPyqQuestions,
  getVerificationExplanation,
  hasReliableExplanation,
  isValidSafeUrl,
  resolveQuestionPaperSet,
  resolveQuestionYear,
} from "../../../pyq/pyqRepository";
import {
  ALL_QUESTION_CATEGORIES,
  ALL_QUESTION_DIFFICULTIES,
} from "../../../questions/questionRepository";
import { deletePyqQuestion } from "../../../db/studyArcDb";
import type {
  ChapterRecord,
  PyqPaperRecord,
  QuestionCategory,
  QuestionDifficulty,
  QuestionRecord,
  SubjectId,
  SubjectRecord,
} from "../../../types";
import { QuestionProvenanceBadge } from "./PyqBadges";

interface PyqBrowserTabProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  papers: PyqPaperRecord[];
  questions: QuestionRecord[];
  filters: PyqFilterCriteria;
  onFiltersChange: (next: PyqFilterCriteria) => void;
  isLoading: boolean;
  onOpenPaperInLibrary: (paper: PyqPaperRecord) => void;
  onAddQuestion: (paperId?: string) => void;
  onEditQuestion: (q: QuestionRecord) => void;
  onNotice: (notice: string) => void;
}

export const PyqBrowserTab: React.FC<PyqBrowserTabProps> = ({
  subjects,
  chapters,
  papers,
  questions,
  filters,
  onFiltersChange,
  isLoading,
  onOpenPaperInLibrary,
  onAddQuestion,
  onEditQuestion,
  onNotice,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const papersById = useMemo(
    () => new Map(papers.map((p) => [p.id, p])),
    [papers]
  );
  const subjectsById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );
  const filterOptions = useMemo(
    () => extractPyqFilterOptions(questions, papers),
    [questions, papers]
  );

  const scopedChapters = useMemo(() => {
    if (!filters.subjectId || filters.subjectId === "all") return chapters;
    return chapters.filter((c) => c.subjectId === filters.subjectId);
  }, [chapters, filters.subjectId]);

  const filteredQuestions = useMemo(
    () => filterPyqQuestions(questions, filters, papers),
    [questions, filters, papers]
  );

  const matchingPapersForFilters = useMemo(() => {
    if (filters.paperId && filters.paperId !== "all") {
      const p = papersById.get(filters.paperId);
      return p ? [p] : [];
    }
    return filterPyqPapers(papers, {
      subjectId: filters.subjectId,
      year: filters.year,
      collectionFilter: filters.collectionFilter,
      paperSet: filters.paperSet,
      searchQuery: filters.searchQuery,
    });
  }, [papers, papersById, filters]);

  const activePaper =
    filters.paperId && filters.paperId !== "all"
      ? papersById.get(filters.paperId)
      : undefined;

  const resetFilters = () => {
    onFiltersChange({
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
  };

  const handleDelete = async (q: QuestionRecord) => {
    await deletePyqQuestion(q.id);
    setConfirmDeleteId(null);
    onNotice("Deleted question from bank. Historical attempts and results were preserved.");
  };

  return (
    <div className="space-y-4">
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50">
              Question Browser ({filteredQuestions.length} matching)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {activePaper
                ? `Filtered to paper: ${activePaper.title} (${activePaper.year} ${activePaper.paperSet})`
                : "Combine filters across subject, chapter, year, set, marks, difficulty, type, and verification status"}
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
              onClick={() => onAddQuestion(activePaper?.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add PYQ Question</span>
            </button>
          </div>
        </div>

        {/* Combined Filters + Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Collection
            </label>
            <select
              aria-label="Filter by collection"
              value={filters.collectionFilter ?? "all"}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  collectionFilter: e.target.value as PyqCollectionFilter,
                  paperId: "all",
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Collections</option>
              <option value="board_all">Board PYQs (Main + Comptt)</option>
              <option value="main_board">Main Board PYQs</option>
              <option value="compartment">Compartment PYQs</option>
              <option value="sample_paper">Official Sample Papers (SQP)</option>
              <option value="user_entered">User-Entered Only</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Subject
            </label>
            <select
              aria-label="Filter by subject"
              value={filters.subjectId ?? "all"}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  subjectId: e.target.value as SubjectId | "all",
                  chapterId: "all",
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Chapter
            </label>
            <select
              aria-label="Filter by chapter"
              value={filters.chapterId ?? "all"}
              onChange={(e) =>
                onFiltersChange({ ...filters, chapterId: e.target.value })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Chapters (incl. Unmapped)</option>
              <option value="unmapped">Unmapped / Chapter Pending</option>
              {scopedChapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Examination Year
            </label>
            <select
              aria-label="Filter by examination year"
              value={filters.year === undefined ? "all" : String(filters.year)}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  year: e.target.value === "all" ? "all" : Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Years</option>
              {filterOptions.years.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Paper Set
            </label>
            <select
              aria-label="Filter by paper set"
              value={filters.paperSet ?? "all"}
              onChange={(e) =>
                onFiltersChange({ ...filters, paperSet: e.target.value })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Sets</option>
              {filterOptions.paperSets.map((setLabel) => (
                <option key={setLabel} value={setLabel}>
                  {setLabel}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Marks
            </label>
            <select
              aria-label="Filter by marks"
              value={filters.marks === undefined ? "all" : String(filters.marks)}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  marks: e.target.value === "all" ? "all" : Number(e.target.value),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">Any Marks</option>
              {filterOptions.marksValues.map((m) => (
                <option key={m} value={m}>
                  {m} {m === 1 ? "Mark" : "Marks"}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Difficulty
            </label>
            <select
              aria-label="Filter by difficulty"
              value={filters.difficulty ?? "all"}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  difficulty: e.target.value as QuestionDifficulty | "all",
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Difficulties</option>
              {ALL_QUESTION_DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Question Type
            </label>
            <select
              aria-label="Filter by question type"
              value={filters.category ?? "all"}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  category: e.target.value as QuestionCategory | "all",
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Question Types</option>
              {ALL_QUESTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Verification Status
            </label>
            <select
              aria-label="Filter by verification status"
              value={filters.verificationFilter ?? "all"}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  verificationFilter: e.target.value as
                    | PyqProvenanceTier
                    | "pyq_only"
                    | "all",
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Sources (Separated)</option>
              <option value="pyq_only">All PYQs Only (Official + User)</option>
              <option value="official_verified_pyq">
                Official Verified PYQs
              </option>
              <option value="user_entered_pyq">
                User-Entered PYQs (Unverified)
              </option>
              <option value="manual_practice">Manual Practice Only</option>
              <option value="ai_generated">AI-Generated Only</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.searchQuery ?? ""}
            onChange={(e) =>
              onFiltersChange({ ...filters, searchQuery: e.target.value })
            }
            placeholder="Search prompt, topic, concept tags, paper code, or year label..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
      </section>

      {/* Results List */}
      {isLoading ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading questions and official paper records from local database…
        </div>
      ) : filteredQuestions.length === 0 ? (
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="text-center space-y-1">
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {matchingPapersForFilters.length > 0
                ? `${matchingPapersForFilters.length} official paper archive(s) match your filters, but their questions have not been extracted yet.`
                : "No questions or paper records match your active filters."}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {matchingPapersForFilters.length > 0
                ? "Download the original CBSE PDF/ZIP below or add questions manually."
                : "Try resetting filters or broadening your search criteria."}
            </p>
          </div>

          {matchingPapersForFilters.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
              {matchingPapersForFilters.map((p) => {
                const subj = subjectsById.get(p.subjectId);
                const safeUrl =
                  p.sourceUrl && isValidSafeUrl(p.sourceUrl) ? p.sourceUrl : undefined;
                return (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {p.title}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {subj?.name ?? p.subjectId} · {p.year} · {p.paperSet}
                        {p.collectionType === "sample_paper"
                          ? " · Official SQP"
                          : p.examType === "compartment"
                            ? " · Compartment"
                            : " · Main Board"}
                      </div>
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                        Available for download — questions not extracted yet
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px]">
                      {safeUrl ? (
                        <a
                          href={safeUrl}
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
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenPaperInLibrary(p)}
                        className="text-slate-600 dark:text-slate-300 hover:underline font-medium"
                      >
                        View in Paper Library
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredQuestions.map((q) => {
            const tier = classifyQuestionProvenance(q);
            const subj = subjectsById.get(q.subjectId);
            const linkedPaper = q.pyqPaperId ? papersById.get(q.pyqPaperId) : undefined;
            const resolvedYear = resolveQuestionYear(q, papersById);
            const resolvedSet = resolveQuestionPaperSet(q, papersById);
            const isAi = tier === "ai_generated";
            const isExpanded = expandedId === q.id;
            const reliableExp = hasReliableExplanation(q);

            return (
              <article
                key={q.id}
                className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-xl p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {subj?.shortName ?? q.subjectId}
                    </span>
                    <span>· {q.chapterTitle}</span>
                    <span>· {q.category}</span>
                    <span>· {q.difficulty}</span>
                    <span className="font-semibold text-sky-600 dark:text-sky-400">
                      · {q.marks} {q.marks === 1 ? "mark" : "marks"}
                    </span>
                    {resolvedYear ? <span>· {resolvedYear}</span> : null}
                    {resolvedSet ? <span>· {resolvedSet}</span> : null}
                  </div>
                  <QuestionProvenanceBadge question={q} />
                </div>

                <p className="text-sm text-slate-900 dark:text-slate-100 whitespace-pre-line">
                  {q.prompt}
                </p>

                {q.options && q.options.length > 0 ? (
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                    {q.options.map((opt, idx) => (
                      <li
                        key={idx}
                        className="px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800"
                      >
                        <span className="font-mono text-slate-400 mr-1.5">
                          ({String.fromCharCode(65 + idx)})
                        </span>
                        {opt}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>Topic: {q.topic}</span>
                    {q.chapterMappingStatus === "unmapped_pending_review" ||
                    q.chapterId.endsWith("-official-pyq") ? (
                      <span className="text-amber-700 dark:text-amber-300">
                        · Chapter mapping pending
                      </span>
                    ) : null}
                    {linkedPaper ? (
                      <span className="text-sky-600 dark:text-sky-400">
                        · Paper: {linkedPaper.title}
                      </span>
                    ) : null}
                    {(q.sourceArchiveUrl || q.sourceUrl || linkedPaper?.sourceUrl) &&
                    isValidSafeUrl(q.sourceArchiveUrl || q.sourceUrl || linkedPaper?.sourceUrl) ? (
                      <a
                        href={q.sourceArchiveUrl || q.sourceUrl || linkedPaper?.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                      >
                        {linkedPaper?.documentFormat === "zip" ||
                        (q.sourceArchiveUrl || q.sourceUrl || "").toLowerCase().endsWith(".zip") ? (
                          <Download className="w-3 h-3" />
                        ) : (
                          <ExternalLink className="w-3 h-3" />
                        )}
                        <span>
                          {linkedPaper?.documentFormat === "zip" ||
                          (q.sourceArchiveUrl || q.sourceUrl || "").toLowerCase().endsWith(".zip")
                            ? "Original Official Archive"
                            : "Original Official PDF"}
                        </span>
                      </a>
                    ) : null}
                    {q.conceptTags.length > 0 ? (
                      <span>· Tags: {q.conceptTags.join(", ")}</span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : q.id)}
                      className="text-sky-600 dark:text-sky-400 hover:underline font-medium"
                    >
                      {isExpanded ? "Hide Details" : "Inspect Details"}
                    </button>
                    {!isAi ? (
                      <button
                        type="button"
                        onClick={() => onEditQuestion(q)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-400">
                        <ShieldAlert className="w-3 h-3" />
                        <span>AI Quarantined</span>
                      </span>
                    )}
                    {confirmDeleteId === q.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(q)}
                          className="px-2 py-1 rounded bg-rose-600 text-white font-medium"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(q.id)}
                        aria-label="Delete question"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-500 hover:border-rose-400/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded ? (
                  <div className="mt-2 pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2 text-xs">
                    <div className="text-slate-600 dark:text-slate-300">
                      <span className="font-semibold">Verification Status:</span>{" "}
                      {getVerificationExplanation(q)}
                    </div>
                    {q.questionNumber || q.sourcePageNumber ? (
                      <div className="text-slate-600 dark:text-slate-300 font-mono">
                        {q.questionNumber ? `Question #${q.questionNumber}` : ""}
                        {q.questionNumber && q.sourcePageNumber ? " · " : ""}
                        {q.sourcePageNumber ? `Source PDF page ${q.sourcePageNumber}` : ""}
                        {q.sectionTag ? ` · ${q.sectionTag}` : ""}
                        {q.pyqPaperCode ? ` · Paper Code ${q.pyqPaperCode}` : ""}
                      </div>
                    ) : null}
                    {q.hasInternalChoice && q.internalChoiceText ? (
                      <div className="p-2 rounded bg-slate-50 dark:bg-[#080D1B] border border-slate-200/70 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                        <span className="font-semibold">OR (Internal Choice):</span>{" "}
                        {q.internalChoiceText}
                      </div>
                    ) : null}
                    <div className="text-slate-700 dark:text-slate-200">
                      <span className="font-semibold">Answer Reference:</span>{" "}
                      {q.correctAnswerText.trim()
                        ? q.correctAnswerText
                        : "Not provided in official question paper (add or check official marking scheme)."}
                    </div>
                    {reliableExp ? (
                      <>
                        {q.markingScheme.filter((s) => s.trim()).length > 0 ? (
                          <div className="text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">Marking Scheme:</span>{" "}
                            {q.markingScheme.filter((s) => s.trim()).join(" · ")}
                          </div>
                        ) : null}
                        {q.explanation.trim() ? (
                          <div className="text-slate-600 dark:text-slate-300">
                            <span className="font-semibold">Explanation:</span>{" "}
                            {q.explanation}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-slate-500 dark:text-slate-400 italic">
                        No verified explanation or marking scheme recorded for
                        this entry.
                      </p>
                    )}
                    {q.sourceDocumentName || q.extractionMethod || q.extractionConfidence ? (
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {q.sourceDocumentName ? `Document: ${q.sourceDocumentName}` : ""}
                        {q.extractionMethod ? ` · Method: ${q.extractionMethod}` : ""}
                        {q.extractionConfidence ? ` · Confidence: ${q.extractionConfidence}` : ""}
                        {q.reviewStatus ? ` · Stage: ${q.reviewStatus}` : ""}
                      </div>
                    ) : null}
                    {q.sourceUrl ? (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                        <span className="font-semibold">Reference URL:</span>{" "}
                        {q.sourceUrl}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
