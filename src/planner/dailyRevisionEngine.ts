import type {
  ChapterRecord,
  ExamEventRecord,
  MistakeRecord,
  RevisionItemRecord,
  SubjectId,
} from "../types";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { classifyRevisionSchedule } from "../utils/revisionEngine";
import { diffCalendarDays } from "../utils/streakEngine";

export type RevisionBlockCategory =
  | "overdue"
  | "due_today"
  | "incorrect_questions"
  | "weak_chapter"
  | "recently_learned"
  | "upcoming_exam";

export interface DailyRevisionBlockItem {
  id: string;
  revisionItem: RevisionItemRecord | null;
  chapter: ChapterRecord;
  subjectId: SubjectId;
  topic: string;
  category: RevisionBlockCategory;
  categoryLabel: string;
  recommendedMinutes: number;
  recommendedQuestionCount: number;
  revisionMethod: string;
  selectionReason: string;
  urgencyRank: number;
  mistakeCountForChapter: number;
}

export function buildDailyRevisionBlock(params: {
  snapshot: CentralAcademicSnapshot;
  revisions: RevisionItemRecord[];
  mistakes: MistakeRecord[];
  exams: ExamEventRecord[];
}): {
  items: DailyRevisionBlockItem[];
  overdueCount: number;
  dueTodayCount: number;
  totalEstimatedMinutes: number;
} {
  const { snapshot, revisions, mistakes, exams } = params;
  const todayIso = snapshot.todayIso;
  const schedule = classifyRevisionSchedule(revisions, todayIso);
  const chaptersById = new Map(
    snapshot.chapterList.map((ev) => [ev.chapter.id, ev.chapter])
  );

  const items: DailyRevisionBlockItem[] = [];
  const includedChapterIds = new Set<string>();

  const uncorrectedMistakesByChapter = new Map<string, MistakeRecord[]>();
  for (const m of mistakes) {
    if (!m.corrected) {
      const list = uncorrectedMistakesByChapter.get(m.chapterId) ?? [];
      list.push(m);
      uncorrectedMistakesByChapter.set(m.chapterId, list);
    }
  }

  // 1. Overdue spaced revisions from existing P3 revisionItems
  for (const { item, daysOverdue } of schedule.overdue) {
    const ch = chaptersById.get(item.chapterId);
    if (!ch) continue;
    const ev = snapshot.masteryMap.get(ch.id);
    const chMistakes = uncorrectedMistakesByChapter.get(ch.id) ?? [];
    includedChapterIds.add(ch.id);
    items.push({
      id: `drb-${item.id}`,
      revisionItem: item,
      chapter: ch,
      subjectId: ch.subjectId,
      topic:
        item.topic ||
        ev?.weakTopics[0] ||
        ch.keyTopics[0] ||
        ch.unit,
      category: "overdue",
      categoryLabel: `Overdue ${daysOverdue}d`,
      recommendedMinutes: item.recommendedMinutes ?? (chMistakes.length > 0 ? 30 : 20),
      recommendedQuestionCount:
        item.recommendedQuestionCount ?? Math.max(4, chMistakes.length + 3),
      revisionMethod:
        item.revisionMethod ??
        (chMistakes.length > 0
          ? "Error-Log Re-Solve + Active Recall"
          : `Spaced Cycle ${item.cycleIndex + 1}/5 (${item.intervalDays}d)`),
      selectionReason:
        item.selectionReason ??
        `Scheduled revision was due ${item.nextDueDate} (${daysOverdue} day${daysOverdue === 1 ? "" : "s"} overdue).`,
      urgencyRank: 100 + Math.min(40, daysOverdue * 4),
      mistakeCountForChapter: chMistakes.length,
    });
  }

  // 2. Spaced revisions due today
  for (const item of schedule.dueToday) {
    const ch = chaptersById.get(item.chapterId);
    if (!ch || includedChapterIds.has(ch.id)) continue;
    const ev = snapshot.masteryMap.get(ch.id);
    const chMistakes = uncorrectedMistakesByChapter.get(ch.id) ?? [];
    includedChapterIds.add(ch.id);
    items.push({
      id: `drb-${item.id}`,
      revisionItem: item,
      chapter: ch,
      subjectId: ch.subjectId,
      topic:
        item.topic ||
        ev?.weakTopics[0] ||
        ch.keyTopics[0] ||
        ch.unit,
      category: "due_today",
      categoryLabel: "Due Today",
      recommendedMinutes: item.recommendedMinutes ?? 20,
      recommendedQuestionCount: item.recommendedQuestionCount ?? 5,
      revisionMethod:
        item.revisionMethod ??
        `Active Recall · Cycle ${item.cycleIndex + 1}/5`,
      selectionReason:
        item.selectionReason ??
        `Spaced-repetition interval (${item.intervalDays}d) falls due today.`,
      urgencyRank: 90,
      mistakeCountForChapter: chMistakes.length,
    });
  }

  // 3. Previously incorrect questions (uncorrected Mistake Notebook chapters)
  for (const [chapterId, chMistakes] of uncorrectedMistakesByChapter.entries()) {
    if (includedChapterIds.has(chapterId)) continue;
    const ch = chaptersById.get(chapterId);
    if (!ch) continue;
    includedChapterIds.add(chapterId);
    const topTopic = chMistakes[0]?.topic || ch.keyTopics[0] || ch.unit;
    items.push({
      id: `drb-err-${chapterId}`,
      revisionItem: null,
      chapter: ch,
      subjectId: ch.subjectId,
      topic: topTopic,
      category: "incorrect_questions",
      categoryLabel: `${chMistakes.length} Open Mistake${chMistakes.length === 1 ? "" : "s"}`,
      recommendedMinutes: 25,
      recommendedQuestionCount: Math.min(8, Math.max(3, chMistakes.length * 2)),
      revisionMethod: "Mistake Notebook Re-Attempt & Concept Check",
      selectionReason: `${chMistakes.length} previously incorrect question${chMistakes.length === 1 ? "" : "s"} still marked uncorrected.`,
      urgencyRank: 84 + Math.min(12, chMistakes.length * 2),
      mistakeCountForChapter: chMistakes.length,
    });
  }

  // 4. Upcoming assessment / exam chapters within next 14 days
  for (const ex of exams) {
    const days = diffCalendarDays(todayIso, ex.examDate);
    if (days < 0 || days > 14) continue;
    const targetChapters =
      ex.targetChapterIds.length > 0
        ? ex.targetChapterIds
            .map((id) => chaptersById.get(id))
            .filter((c): c is ChapterRecord => Boolean(c))
        : snapshot.chapterList
            .filter(
              (ev) =>
                (ex.subjectId === "all" || ev.chapter.subjectId === ex.subjectId) &&
                !ev.chapter.isPlaceholder
            )
            .map((ev) => ev.chapter)
            .slice(0, 2);

    for (const ch of targetChapters) {
      if (includedChapterIds.has(ch.id)) continue;
      const ev = snapshot.masteryMap.get(ch.id);
      includedChapterIds.add(ch.id);
      items.push({
        id: `drb-exam-${ex.id}-${ch.id}`,
        revisionItem: null,
        chapter: ch,
        subjectId: ch.subjectId,
        topic: ev?.weakTopics[0] || ch.keyTopics[0] || ch.unit,
        category: "upcoming_exam",
        categoryLabel: `Exam in ${days}d`,
        recommendedMinutes: 25,
        recommendedQuestionCount: 6,
        revisionMethod: "Exam-Targeted Quick Recall & Timed Drill",
        selectionReason: `Targeted for upcoming "${ex.title}" (${ex.examDate}).`,
        urgencyRank: 78 + Math.max(0, 14 - days),
        mistakeCountForChapter: 0,
      });
    }
  }

  // 5. Weak chapters & recently learned chapters needing reinforcement
  for (const ev of snapshot.chapterList) {
    const ch = ev.chapter;
    if (includedChapterIds.has(ch.id)) continue;
    if (ev.adaptiveState === "Locked") continue;

    if (
      ev.masteryScore !== null &&
      ev.masteryScore < 65 &&
      ev.totalQuestionsAttempted > 0
    ) {
      includedChapterIds.add(ch.id);
      items.push({
        id: `drb-weak-${ch.id}`,
        revisionItem: null,
        chapter: ch,
        subjectId: ch.subjectId,
        topic: ev.weakTopics[0] || ch.keyTopics[0] || ch.unit,
        category: "weak_chapter",
        categoryLabel: `Mastery ${ev.masteryScore}%`,
        recommendedMinutes: 25,
        recommendedQuestionCount: 6,
        revisionMethod: "Targeted Formula Review + Mixed Practice",
        selectionReason: `Demonstrated mastery (${ev.masteryScore}%) is below 65% target.`,
        urgencyRank: 72,
        mistakeCountForChapter: ev.uncorrectedMistakeCount,
      });
    } else if (
      (ch.status === "Learning" || ev.adaptiveState === "Learning") &&
      ev.focusMinutes > 0
    ) {
      includedChapterIds.add(ch.id);
      items.push({
        id: `drb-learn-${ch.id}`,
        revisionItem: null,
        chapter: ch,
        subjectId: ch.subjectId,
        topic: ch.keyTopics[0] || ch.unit,
        category: "recently_learned",
        categoryLabel: "Recent Concept",
        recommendedMinutes: 15,
        recommendedQuestionCount: 4,
        revisionMethod: "Same-Day Concept Summary + 4 Check Questions",
        selectionReason:
          "Recently studied concept with no scheduled spaced-repetition item yet.",
        urgencyRank: 60,
        mistakeCountForChapter: 0,
      });
    }
  }

  items.sort((a, b) => b.urgencyRank - a.urgencyRank);
  const capped = items.slice(0, 8);
  const totalEstimatedMinutes = capped.reduce(
    (s, it) => s + it.recommendedMinutes,
    0
  );

  return {
    items: capped,
    overdueCount: schedule.overdue.length,
    dueTodayCount: schedule.dueToday.length,
    totalEstimatedMinutes,
  };
}
