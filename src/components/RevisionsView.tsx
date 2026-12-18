import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  History,
  Plus,
  Trash2,
} from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  RevisionItemRecord,
  SubjectId,
  SubjectRecord,
} from "../types";
import {
  completeRevisionItem,
  deleteRevisionItem,
  rescheduleRevisionItem,
  scheduleChapterRevision,
} from "../db/studyArcDb";
import { getTodayIso } from "../utils/gamification";
import {
  DEFAULT_REVISION_INTERVALS,
  classifyRevisionSchedule,
} from "../utils/revisionEngine";
import { addDaysToIso } from "../utils/streakEngine";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { REWARD_RULES } from "../utils/xpEngine";

interface RevisionsViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  revisions: RevisionItemRecord[];
}

export const RevisionsView: React.FC<RevisionsViewProps> = ({
  subjects,
  chapters,
  revisions,
}) => {
  const todayIso = getTodayIso();
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>("physics");
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    () => chapters.find((c) => c.subjectId === "physics")?.id ?? chapters[0]?.id ?? ""
  );
  const [startDateIso, setStartDateIso] = useState<string>(todayIso);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === selectedSubject),
    [chapters, selectedSubject]
  );

  const activeChapterId = useMemo(
    () =>
      subjectChapters.find((c) => c.id === selectedChapterId)?.id ??
      subjectChapters[0]?.id ??
      "",
    [subjectChapters, selectedChapterId]
  );

  const scheduleGroups = useMemo(
    () => classifyRevisionSchedule(revisions, todayIso),
    [revisions, todayIso]
  );

  const flattenedHistory = useMemo(() => {
    const entries: Array<{
      key: string;
      subjectId: SubjectId;
      chapterTitle: string;
      cycle: number;
      intervalDays: number;
      scheduledFor: string;
      completedDate: string;
      completedAt: string;
      understood?: boolean;
    }> = [];
    for (const rev of revisions) {
      for (const h of rev.history) {
        entries.push({
          key: `${rev.id}-${h.cycle}-${h.completedAt}`,
          subjectId: rev.subjectId,
          chapterTitle: rev.chapterTitle,
          cycle: h.cycle,
          intervalDays: h.intervalDays,
          scheduledFor: h.scheduledFor,
          completedDate: h.completedDate,
          completedAt: h.completedAt,
          understood: h.understood,
        });
      }
    }
    return entries.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }, [revisions]);

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChapterId) return;
    const item = await scheduleChapterRevision({
      chapterId: activeChapterId,
      startDateIso,
    });
    if (item) {
      setFeedback(
        `Scheduled "${item.chapterTitle}" · Cycle ${item.cycleIndex + 1} (${item.intervalDays}d) due ${item.nextDueDate}.`
      );
    }
  };

  const handleCompleteRevision = async (
    rev: RevisionItemRecord,
    understood: boolean
  ) => {
    const res = await completeRevisionItem({
      revisionId: rev.id,
      completedDateIso: todayIso,
      understood,
    });
    setConfirmingId(null);
    if (res.item) {
      const outcomeNote = understood
        ? "Marked Understood."
        : "Marked as needing extra practice.";
      setFeedback(
        res.item.status === "completed_cycle"
          ? `Completed all 5 spaced-revision cycles for "${res.item.chapterTitle}" (+${res.xpAwarded} XP). ${outcomeNote}`
          : `Completed Cycle ${res.item.cycleIndex} (+${res.xpAwarded} XP). ${outcomeNote} Next review scheduled for ${res.item.nextDueDate} (+${res.item.intervalDays}d).`
      );
    }
  };

  const renderRevisionRow = (
    rev: RevisionItemRecord,
    daysOverdue: number
  ) => {
    const subj = getSubjectById(rev.subjectId, subjects);
    const theme = getSubjectVisualTheme(rev.subjectId);
    const cycleNum = rev.cycleIndex + 1;
    const isDueToday = daysOverdue === 0 && rev.nextDueDate === todayIso;

    return (
      <div
        key={rev.id}
        className={`p-4 rounded-xl border transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          daysOverdue > 0
            ? "bg-rose-500/6 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800/70"
            : isDueToday
              ? "bg-amber-500/8 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700/60"
              : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800/90"
        }`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className={`font-semibold ${theme.textClass}`}>
              {subj.shortName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Cycle {cycleNum}/{DEFAULT_REVISION_INTERVALS.length} ({rev.intervalDays}d interval)
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Due {rev.nextDueDate}</span>
            {daysOverdue > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-medium text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="w-3 h-3" />
                  {daysOverdue}d overdue
                </span>
              </>
            ) : isDueToday ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-amber-600 dark:text-amber-400">
                  Due today
                </span>
              </>
            ) : null}
          </div>
          <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-50 truncate">
            {rev.chapterTitle}
          </div>
          {rev.chapterReferenceStatus === "unavailable" ||
          rev.chapterId === "unavailable" ? (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Unavailable chapter · Historical schedule
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="date"
            aria-label={`Reschedule ${rev.chapterTitle}`}
            value={rev.nextDueDate}
            onChange={(e) =>
              e.target.value && rescheduleRevisionItem(rev.id, e.target.value)
            }
            className="px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:border-sky-500"
          />

          <button
            type="button"
            onClick={() =>
              rescheduleRevisionItem(rev.id, addDaysToIso(todayIso, 1))
            }
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            +1d
          </button>

          {confirmingId === rev.id ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleCompleteRevision(rev, true)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap"
              >
                Understood (+{REWARD_RULES.revisionCompleteXp} XP)
              </button>
              <button
                type="button"
                onClick={() => handleCompleteRevision(rev, false)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-400/60 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 whitespace-nowrap"
              >
                Needs Practice
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingId(rev.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Mark Reviewed (+{REWARD_RULES.revisionCompleteXp} XP)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => deleteRevisionItem(rev.id)}
            aria-label={`Remove revision for ${rev.chapterTitle}`}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Schedule New Revision Bar */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-50">
              Spaced Revision Scheduler
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Default intervals: {DEFAULT_REVISION_INTERVALS.join("d, ")}d · Next review calculated from actual completion date
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-amber-600 dark:text-amber-400 font-semibold">
            +{REWARD_RULES.revisionCompleteXp} XP per cycle
          </span>
        </div>

        <form
          onSubmit={handleSchedule}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-200/80 dark:border-slate-800/80"
        >
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Subject
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => {
                const nextSubj = e.target.value as SubjectId;
                setSelectedSubject(nextSubj);
                const first = chapters.find((c) => c.subjectId === nextSubj);
                setSelectedChapterId(first?.id ?? "");
              }}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Chapter to Schedule
            </label>
            <select
              value={activeChapterId}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            >
              {subjectChapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Base Date (+1d)
            </label>
            <input
              type="date"
              value={startDateIso}
              onChange={(e) => e.target.value && setStartDateIso(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={!activeChapterId}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white active:scale-[0.98] transition-all whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule</span>
            </button>
          </div>
        </form>

        {feedback ? (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
            {feedback}
          </div>
        ) : null}
      </section>

      {/* Overdue + Upcoming Revisions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Active Revision Queue
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {scheduleGroups.overdue.length} overdue · {scheduleGroups.dueToday.length} due today · {scheduleGroups.upcoming.length} upcoming
              </p>
            </div>
            <CalendarClock className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>

          {scheduleGroups.overdue.length === 0 &&
          scheduleGroups.dueToday.length === 0 &&
          scheduleGroups.upcoming.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No chapters scheduled for spaced revision yet. Select a chapter above to begin its 1d → 3d → 7d → 14d → 30d schedule.
            </div>
          ) : (
            <div className="space-y-3">
              {scheduleGroups.overdue.map(({ item, daysOverdue }) =>
                renderRevisionRow(item, daysOverdue)
              )}
              {scheduleGroups.dueToday.map((item) => renderRevisionRow(item, 0))}
              {scheduleGroups.upcoming.map((item) => renderRevisionRow(item, -1))}
            </div>
          )}
        </section>

        {/* Revision History */}
        <section className="lg:col-span-4 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
                Revision History
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Completed spaced-repetition logs
              </p>
            </div>
            <History className="w-4 h-4 text-violet-500 dark:text-violet-400" />
          </div>

          {flattenedHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No completed revisions yet. Mark a scheduled review as reviewed to log history.
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
              {flattenedHistory.slice(0, 12).map((h) => {
                const subj = getSubjectById(h.subjectId, subjects);
                const theme = getSubjectVisualTheme(h.subjectId);
                return (
                  <div key={h.key} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold ${theme.textClass}`}>
                        {subj.shortName} · Cycle {h.cycle}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {h.completedDate}
                        {h.understood !== undefined
                          ? h.understood
                            ? " · Clear"
                            : " · Weak"
                          : ""}
                      </span>
                    </div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {h.chapterTitle}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
