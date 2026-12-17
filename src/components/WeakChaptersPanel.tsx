import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Play,
  ShieldCheck,
} from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  PracticeLogRecord,
  RevisionItemRecord,
  StudySessionLog,
  SubjectRecord,
} from "../types";
import { logChapterPractice, scheduleChapterRevision } from "../db/studyArcDb";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { analyzeChaptersPerformance } from "../utils/weakChapterAnalysis";

interface WeakChaptersPanelProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  practiceLogs: PracticeLogRecord[];
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  compact?: boolean;
}

export const WeakChaptersPanel: React.FC<WeakChaptersPanelProps> = ({
  subjects,
  chapters,
  sessions,
  revisions,
  practiceLogs,
  onStartFocusOnChapter,
  compact = false,
}) => {
  const [loggingChapterId, setLoggingChapterId] = useState<string | null>(null);
  const [correctInput, setCorrectInput] = useState<number>(8);
  const [totalInput, setTotalInput] = useState<number>(10);
  const [notesInput, setNotesInput] = useState<string>("");
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const report = useMemo(
    () =>
      analyzeChaptersPerformance({
        chapters,
        sessions,
        revisions,
        practiceLogs,
      }),
    [chapters, sessions, revisions, practiceLogs]
  );

  const handleSavePractice = async (e: React.FormEvent, chapter: ChapterRecord) => {
    e.preventDefault();
    const rec = await logChapterPractice({
      chapterId: chapter.id,
      correctCount: correctInput,
      totalCount: totalInput,
      notes: notesInput,
    });
    if (rec) {
      setActionMsg(
        `Recorded ${rec.correctCount}/${rec.totalCount} (${rec.accuracyPercent}%) practice score for ${chapter.title}.`
      );
    }
    setLoggingChapterId(null);
    setNotesInput("");
  };

  const handleScheduleRev = async (chapter: ChapterRecord) => {
    const rev = await scheduleChapterRevision({ chapterId: chapter.id });
    if (rev) {
      setActionMsg(
        `Revision scheduled for "${chapter.title}" due ${rev.nextDueDate}.`
      );
    }
  };

  const recommendations = compact
    ? report.priorityRecommendations.slice(0, 4)
    : report.priorityRecommendations;

  return (
    <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
            Chapter Performance & Weak Chapter Analysis
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Derived strictly from chapter mastery, practice attempts, and spaced-revision dates
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-emerald-600 dark:text-emerald-400">
            {report.strongChapters.length} Strong
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="text-amber-600 dark:text-amber-400">
            {report.needsPractice.length} Need Practice
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="text-rose-600 dark:text-rose-400">
            {report.needsRevision.length} Need Revision
          </span>
        </div>
      </div>

      {actionMsg ? (
        <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
          {actionMsg}
        </div>
      ) : null}

      {recommendations.length === 0 ? (
        <div className="p-5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800/90 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2.5">
          {report.strongChapters.length > 0 ? (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>
                No weak or overdue chapters detected across your active chapters.
              </span>
            </>
          ) : (
            <>
              <BookOpen className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                Not enough data yet. Edit chapter status, log a focus session, record a practice score, or schedule revisions to generate chapter diagnostics.
              </span>
            </>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {recommendations.map((item) => {
            const subj = getSubjectById(item.chapter.subjectId, subjects);
            const theme = getSubjectVisualTheme(item.chapter.subjectId);
            const isLogging = loggingChapterId === item.chapter.id;

            return (
              <div key={item.chapter.id} className="py-3.5 first:pt-0 last:pb-0 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className={`font-semibold ${theme.textClass}`}>
                        {subj.shortName}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          item.bucket === "needs_revision"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        <AlertCircle className="w-3.5 h-3.5" />
                        {item.bucket === "needs_revision"
                          ? "Needs Revision"
                          : "Needs Practice"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Accuracy:{" "}
                        {item.practiceAccuracyPercent !== null
                          ? `${item.practiceAccuracyPercent}%`
                          : "Not enough data yet"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Last revision:{" "}
                        {item.lastRevisionDate ?? "Not enough data yet"}
                      </span>
                    </div>

                    <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50 truncate">
                      {item.chapter.title}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {item.reasons.join(" · ")}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartFocusOnChapter(item.chapter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      <span>Focus</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleScheduleRev(item.chapter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <CalendarClock className="w-3 h-3" />
                      <span>Schedule Revision</span>
                    </button>

                    {!compact ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLoggingChapterId(isLogging ? null : item.chapter.id)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap"
                      >
                        <ClipboardCheck className="w-3 h-3" />
                        <span>Log Practice</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {isLogging ? (
                  <form
                    onSubmit={(e) => handleSavePractice(e, item.chapter)}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Correct Answers
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={correctInput}
                        onChange={(e) => setCorrectInput(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Total Questions
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={totalInput}
                        onChange={(e) => setTotalInput(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <label className="block text-[11px] text-slate-500 mb-1">
                        Practice Set Note
                      </label>
                      <input
                        type="text"
                        value={notesInput}
                        onChange={(e) => setNotesInput(e.target.value)}
                        placeholder="e.g., NCERT Exemplar MCQs"
                        className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        className="w-full px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
                      >
                        Save Score
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {!compact && report.strongChapters.length > 0 ? (
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Strong Chapters ({report.strongChapters.length})</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {report.strongChapters.slice(0, 6).map((s) => {
              const subj = getSubjectById(s.chapter.subjectId, subjects);
              return (
                <div
                  key={s.chapter.id}
                  className="p-3 rounded-xl bg-slate-50/80 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800/80 text-xs"
                >
                  <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {s.chapter.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                    {subj.shortName} · {s.chapter.progressPercent}% ·{" "}
                    {s.practiceAccuracyPercent !== null
                      ? `${s.practiceAccuracyPercent}% acc`
                      : "Mastered"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
};
