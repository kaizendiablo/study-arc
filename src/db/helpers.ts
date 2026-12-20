import type {
  ChapterRecord,
  ChapterReferenceStatus,
  ChapterStatus,
  MissionKey,
  MissionRecord,
  ProgressRecord,
  StudySessionLog,
  TaskPriority,
} from "../types";
import { MILESTONE_LABELS, MILESTONE_XP } from "../utils/gamification";

export const UNAVAILABLE_CHAPTER_ID = "unavailable";

export const VALID_STATUSES: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

export const VALID_MISSION_KEYS: MissionKey[] = ["concepts", "ncert", "pyqs"];

export const VALID_CHAPTER_REF_STATUSES: ChapterReferenceStatus[] = [
  "linked",
  "unavailable",
];

export const VALID_TASK_PRIORITIES: TaskPriority[] = ["Low", "Medium", "High"];

export function isValidIsoCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function sanitizePlannedMinutes(value: unknown, fallback = 25): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(240, Math.max(5, Math.round(value)));
}

let txSeqCounter = 0;
export function nextUniqueTxId(prefix = "tx"): string {
  txSeqCounter += 1;
  return `${prefix}-${Date.now()}-${txSeqCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface SessionIntegrityAudit {
  sessions: StudySessionLog[];
  total: number;
  linked: number;
  relinked: number;
  unavailable: number;
  changed: boolean;
}

export function auditStudySessionReferences(
  chapters: ChapterRecord[],
  sessions: StudySessionLog[]
): SessionIntegrityAudit {
  const chaptersById = new Map<string, ChapterRecord>();
  const chaptersBySubjectAndTitle = new Map<string, ChapterRecord[]>();

  for (const ch of chapters) {
    chaptersById.set(ch.id, ch);
    const normalizedTitle = ch.title.trim().toLowerCase();
    if (normalizedTitle.length > 0) {
      const key = `${ch.subjectId}::${normalizedTitle}`;
      const list = chaptersBySubjectAndTitle.get(key) ?? [];
      list.push(ch);
      chaptersBySubjectAndTitle.set(key, list);
    }
  }

  let linked = 0;
  let relinked = 0;
  let unavailable = 0;
  let changed = false;

  const reconciled = sessions.map((session): StudySessionLog => {
    const byId = chaptersById.get(session.chapterId);
    if (byId && byId.subjectId === session.subjectId) {
      linked += 1;
      if (session.chapterReferenceStatus !== "linked") {
        changed = true;
        return { ...session, chapterReferenceStatus: "linked" };
      }
      return session;
    }

    const canAttemptTitleMatch =
      session.chapterId !== UNAVAILABLE_CHAPTER_ID &&
      session.chapterReferenceStatus !== "unavailable";
    const normalizedTitle = session.chapterTitle.trim().toLowerCase();

    if (canAttemptTitleMatch && normalizedTitle.length > 0) {
      const candidates =
        chaptersBySubjectAndTitle.get(`${session.subjectId}::${normalizedTitle}`) ??
        [];
      if (candidates.length === 1) {
        const match = candidates[0];
        relinked += 1;
        changed = true;
        return {
          ...session,
          chapterId: match.id,
          chapterTitle: match.title,
          chapterReferenceStatus: "linked",
        };
      }
    }

    unavailable += 1;
    if (
      session.chapterId !== UNAVAILABLE_CHAPTER_ID ||
      session.chapterReferenceStatus !== "unavailable"
    ) {
      changed = true;
      return {
        ...session,
        chapterId: UNAVAILABLE_CHAPTER_ID,
        chapterReferenceStatus: "unavailable",
      };
    }
    return session;
  });

  return {
    sessions: reconciled,
    total: sessions.length,
    linked,
    relinked,
    unavailable,
    changed,
  };
}

export function reconcileStudySessions(
  chapters: ChapterRecord[],
  sessions: StudySessionLog[]
): StudySessionLog[] {
  return auditStudySessionReferences(chapters, sessions).sessions;
}

export function createMissionsForChapter(
  chapter: Pick<ChapterRecord, "id" | "subjectId">,
  initialCompleted?: Partial<Record<MissionKey, boolean>>
): MissionRecord[] {
  const now = new Date().toISOString();
  return VALID_MISSION_KEYS.map((key) => {
    const done = Boolean(initialCompleted?.[key]);
    return {
      id: `${chapter.id}::${key}`,
      chapterId: chapter.id,
      subjectId: chapter.subjectId,
      key,
      title: MILESTONE_LABELS[key],
      xp: MILESTONE_XP[key],
      completed: done,
      completedAt: done ? now : null,
    };
  });
}

export function createEmptyProgressRecord(): ProgressRecord {
  return {
    id: "main",
    xp: 0,
    streakDays: 0,
    longestStreakDays: 0,
    lastStudyDate: null,
    schemaVersion: 7,
    activities: [],
    updatedAt: new Date().toISOString(),
  };
}
