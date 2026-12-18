import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  HelpCircle,
  Sparkles,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import {
  completeRevisionItem,
  rescheduleRevisionItem,
  scheduleChapterRevision,
} from "../db/studyArcDb";
import { buildDailyRevisionBlock } from "../planner/dailyRevisionEngine";
import type {
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  RevisionItemRecord,
  SubjectRecord,
} from "../types";
import { addDaysToIso } from "../utils/streakEngine";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { REWARD_RULES } from "../utils/xpEngine";

interface DailyRevisionBlockProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
  compact?: boolean;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onOpenRevisionsTab: () => void;
}

export const DailyRevisionBlock: React.FC<DailyRevisionBlockProps> = ({
  snapshot,
  subjects,
  revisions,
  mistakes,
  exams,
  compact = false,
  onPracticeChapter,
  onOpenRevisionsTab,
}) => {
  const [confirmingRevisionId, setConfirmingRevisionId] = useState<string | null>(
    null
  );
  const [feedback, setFeedback] = useState<string | null>(null);

  const block = useMemo(
    () =>
      buildDailyRevisionBlock({
        snapshot,
        revisions,
        mistakes,
        exams,
      }),
    [snapshot, revisions, mistakes, exams]
  );

  const displayedItems = compact ? block.items.slice(0, 4) : block.items;

  const handleMarkReviewed = async (
    revisionId: string,
    understood: boolean
  ) => {
    const res = await completeRevisionItem({
      revisionId,
      completedDateIso: snapshot.todayIso,
      understood,
    });
    setConfirmingRevisionId(null);
    if (res.item) {
      setFeedback(
        understood
          ? `Reviewed "${res.item.chapterTitle}" (+${res.xpAwarded} XP). Next check scheduled for ${res.item.nextDueDate}.`
          : `Logged "${res.item.chapterTitle}" as needing reinforcement (+${res.xpAwarded} XP).`
      );
    }
  };

  const handleScheduleQuickRevision = async (chapter: ChapterRecord) => {
    const created = await scheduleChapterRevision({
      chapterId: chapter.id,
      startDateIso: snapshot.todayIso,
    });
    if (created) {
      setFeedback(
        `Added "${chapter.title}" to Spaced Revisions (due ${created.nextDueDate}).`
      );
    }
  };

  return (
    <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Daily Revision Block
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {block.overdueCount} overdue · {block.dueTodayCount} due today ·{" "}
            {block.items.length} priority item{block.items.length === 1 ? "" : "s"} (~
            {block.totalEstimatedMinutes}m)
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenRevisionsTab}
          className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <span>Full Revision Schedule</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {feedback ? (
        <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
          {feedback}
        </div>
      ) : null}

      {displayedItems.length === 0 ? (
        <div className="py-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
          <Sparkles className="w-5 h-5 mx-auto text-slate-400" />
          <p>
            No urgent revisions due right now. Schedule spaced reviews or log Question Forge attempts to build your daily recall loop.
          </p>
          <button
            type="button"
            onClick={onOpenRevisionsTab}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Schedule Chapter Revision
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {displayedItems.map((item) => {
            const subj = getSubjectById(item.subjectId, subjects);
            const theme = getSubjectVisualTheme(item.subjectId);
            const isOverdue = item.category === "overdue";
            const isConfirming = confirmingRevisionId === item.id;

            return (
              <div
                key={item.id}
                className="py-3.5 first:pt-0 last:pb-0 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`font-semibold ${theme.textClass}`}>
                      {subj.shortName}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span
                      className={`font-mono tabular-nums font-medium ${
                        isOverdue
                          ? "text-rose-600 dark:text-rose-400"
                          : item.category === "due_today" ||
                              item.category === "incorrect_questions"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-slate-500 dark:text-slate-400"
                      }`}
                    >
                      {isOverdue ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" />
                          {item.categoryLabel}
                        </span>
                      ) : (
                        item.categoryLabel
                      )}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {item.recommendedMinutes}m · {item.recommendedQuestionCount} Qs
                    </span>
                  </div>

                  <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.chapter.title}
                    {item.topic && item.topic !== item.chapter.title
                      ? ` — ${item.topic}`
                      : ""}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.selectionReason} Recommended: {item.revisionMethod}.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onPracticeChapter(item.chapter, item.topic)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <HelpCircle className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    <span>Recall Qs</span>
                  </button>

                  {item.revisionItem ? (
                    isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleMarkReviewed(item.revisionItem!.id, true)
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap"
                        >
                          Understood (+{REWARD_RULES.revisionCompleteXp} XP)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleMarkReviewed(item.revisionItem!.id, false)
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-400/60 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 whitespace-nowrap"
                        >
                          Still Weak
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            rescheduleRevisionItem(
                              item.revisionItem!.id,
                              addDaysToIso(snapshot.todayIso, 1)
                            )
                          }
                          className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          +1d
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingRevisionId(item.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Reviewed</span>
                        </button>
                      </>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleScheduleQuickRevision(item.chapter)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 text-white whitespace-nowrap"
                    >
                      Schedule Cycle
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
