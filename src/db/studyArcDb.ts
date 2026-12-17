import Dexie, { type Table } from "dexie";
import {
  ACADEMIC_YEAR,
  SUBJECTS,
  buildPlaceholderChapters,
  getSubjectById,
  isValidSubjectId,
} from "../data/curriculum";
import type {
  ChapterRecord,
  ChapterReferenceStatus,
  ChapterStatus,
  MissionKey,
  MissionRecord,
  ProgressRecord,
  StudyArcBackup,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
  UserPreferences,
} from "../types";
import {
  LEGACY_STORAGE_KEY,
  MILESTONE_LABELS,
  MILESTONE_XP,
  defaultPercentForStatus,
  deriveStatusFromPercent,
  loadPreferences,
  savePreferences,
  updateStreakFromProgress,
} from "../utils/gamification";

export const UNAVAILABLE_CHAPTER_ID = "unavailable";

const VALID_STATUSES: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

const VALID_MISSION_KEYS: MissionKey[] = ["concepts", "ncert", "pyqs"];
const VALID_CHAPTER_REF_STATUSES: ChapterReferenceStatus[] = [
  "linked",
  "unavailable",
];

export class StudyArcDatabase extends Dexie {
  subjects!: Table<SubjectRecord, SubjectId>;
  chapters!: Table<ChapterRecord, string>;
  missions!: Table<MissionRecord, string>;
  studySessions!: Table<StudySessionLog, string>;
  progress!: Table<ProgressRecord, string>;

  constructor(dbName = "study_arc_db") {
    super(dbName);

    this.version(1).stores({
      subjects: "&id, code, order",
      chapters: "&id, subjectId, status, order",
      missions: "&id, chapterId, subjectId, key, completed",
      studySessions: "&id, subjectId, chapterId, completedAt",
      progress: "&id",
    });

    this.version(2)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
        missions: "&id, chapterId, subjectId, key, completed",
        studySessions: "&id, subjectId, chapterId, completedAt",
        progress: "&id",
      })
      .upgrade(async (tx) => {
        await tx
          .table<SubjectRecord>("subjects")
          .toCollection()
          .modify((subj) => {
            if (!subj.academicYear) subj.academicYear = ACADEMIC_YEAR;
          });
        await tx
          .table<ChapterRecord>("chapters")
          .toCollection()
          .modify((ch) => {
            if (!ch.academicYear) ch.academicYear = ACADEMIC_YEAR;
            if (typeof ch.progressPercent !== "number") {
              ch.progressPercent = defaultPercentForStatus(ch.status ?? "Not Started");
            }
            ch.status = deriveStatusFromPercent(ch.progressPercent);
          });
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 2;
          });
      });

    this.version(3)
      .stores({
        subjects: "&id, code, academicYear, order",
        chapters: "&id, subjectId, status, academicYear, order",
        missions: "&id, chapterId, subjectId, key, completed",
        studySessions: "&id, subjectId, chapterId, completedAt",
        progress: "&id",
      })
      .upgrade(async (tx) => {
        const [chapters, sessions] = await Promise.all([
          tx.table<ChapterRecord>("chapters").toArray(),
          tx.table<StudySessionLog>("studySessions").toArray(),
        ]);
        const audit = auditStudySessionReferences(chapters, sessions);
        if (audit.changed && audit.sessions.length > 0) {
          await tx.table<StudySessionLog>("studySessions").bulkPut(audit.sessions);
        }
        await tx
          .table<ProgressRecord>("progress")
          .toCollection()
          .modify((p) => {
            p.schemaVersion = 3;
          });
      });
  }
}

export const db = new StudyArcDatabase();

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

export async function reconcileStudySessionsInDb(
  targetDb: StudyArcDatabase = db
): Promise<SessionIntegrityAudit> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.studySessions],
    async () => {
      const [chapters, sessions] = await Promise.all([
        targetDb.chapters.toArray(),
        targetDb.studySessions.toArray(),
      ]);
      const audit = auditStudySessionReferences(chapters, sessions);
      if (audit.changed && audit.sessions.length > 0) {
        await targetDb.studySessions.bulkPut(audit.sessions);
      }
      return audit;
    }
  );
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

function createEmptyProgressRecord(): ProgressRecord {
  return {
    id: "main",
    xp: 0,
    streakDays: 0,
    lastStudyDate: null,
    schemaVersion: 3,
    activities: [],
    updatedAt: new Date().toISOString(),
  };
}

let initPromise: Promise<void> | null = null;

export function initializeStudyDatabase(targetDb: StudyArcDatabase = db): Promise<void> {
  if (targetDb === db && initPromise) return initPromise;

  const run = async () => {
    await targetDb.open();
    const existingSubjects = await targetDb.subjects.count();
    if (existingSubjects > 0) {
      // Ensure main progress record exists even if interrupted previously
      const prog = await targetDb.progress.get("main");
      if (!prog) {
        await targetDb.progress.put(createEmptyProgressRecord());
      } else if ((prog.schemaVersion ?? 0) < 3) {
        await targetDb.progress.put({
          ...prog,
          schemaVersion: 3,
          updatedAt: new Date().toISOString(),
        });
      }
      await reconcileStudySessionsInDb(targetDb);
      return;
    }

    // Check if user had non-demo progress in legacy localStorage
    let legacyData: {
      xp?: number;
      streakDays?: number;
      lastStudyDate?: string | null;
      dailyGoalMinutes?: number;
      boardExamDate?: string;
      darkMode?: boolean;
      isDemoSeeded?: boolean;
      progress?: Record<string, { concepts?: boolean; ncert?: boolean; pyqs?: boolean }>;
      sessions?: StudySessionLog[];
      activities?: ProgressRecord["activities"];
    } | null = null;

    if (typeof localStorage !== "undefined") {
      try {
        const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          // Migrate user preferences to lightweight prefs key
          const prefs = loadPreferences();
          savePreferences({
            dailyGoalMinutes:
              typeof parsed.dailyGoalMinutes === "number"
                ? parsed.dailyGoalMinutes
                : prefs.dailyGoalMinutes,
            boardExamDate:
              typeof parsed.boardExamDate === "string" && parsed.boardExamDate
                ? parsed.boardExamDate
                : prefs.boardExamDate,
            darkMode:
              typeof parsed.darkMode === "boolean" ? parsed.darkMode : prefs.darkMode,
          });
          // Only preserve user progress if they had customized beyond seeded demo state
          if (parsed && parsed.isDemoSeeded === false && (parsed.xp > 0 || (parsed.sessions?.length ?? 0) > 0)) {
            legacyData = parsed;
          }
          localStorage.removeItem(LEGACY_STORAGE_KEY);
        }
      } catch {
        // Ignore malformed legacy localStorage
      }
    }

    const placeholders = buildPlaceholderChapters();
    const missions: MissionRecord[] = [];
    for (const ch of placeholders) {
      missions.push(...createMissionsForChapter(ch));
    }

    const initialProgress: ProgressRecord = legacyData
      ? {
          id: "main",
          xp: Math.max(0, Number(legacyData.xp) || 0),
          streakDays: Math.max(0, Number(legacyData.streakDays) || 0),
          lastStudyDate: legacyData.lastStudyDate ?? null,
          schemaVersion: 3,
          activities: Array.isArray(legacyData.activities) ? legacyData.activities.slice(0, 30) : [],
          updatedAt: new Date().toISOString(),
        }
      : createEmptyProgressRecord();

    const rawInitialSessions: StudySessionLog[] = legacyData?.sessions
      ? legacyData.sessions.filter(
          (s) => s && typeof s.id === "string" && isValidSubjectId(s.subjectId)
        )
      : [];
    const initialSessions = reconcileStudySessions(placeholders, rawInitialSessions);

    await targetDb.transaction(
      "rw",
      [targetDb.subjects, targetDb.chapters, targetDb.missions, targetDb.studySessions, targetDb.progress],
      async () => {
        await targetDb.subjects.bulkPut(SUBJECTS);
        await targetDb.chapters.bulkPut(placeholders);
        await targetDb.missions.bulkPut(missions);
        if (initialSessions.length > 0) {
          await targetDb.studySessions.bulkPut(initialSessions);
        }
        await targetDb.progress.put(initialProgress);
      }
    );
  };

  const promise = run().catch((err) => {
    if (targetDb === db) initPromise = null;
    throw err;
  });

  if (targetDb === db) {
    initPromise = promise;
  }
  return promise;
}

export async function createChapter(
  input: {
    subjectId: SubjectId;
    unit: string;
    title: string;
    status?: ChapterStatus;
    progressPercent?: number;
    marksWeight?: number;
    notes?: string;
    keyTopics?: string[];
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterRecord> {
  const existing = await targetDb.chapters
    .where("subjectId")
    .equals(input.subjectId)
    .toArray();
  const maxOrder = existing.reduce((max, c) => Math.max(max, c.order), 0);

  const resolvedPercent =
    typeof input.progressPercent === "number"
      ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
      : defaultPercentForStatus(input.status ?? "Not Started");
  const resolvedStatus =
    input.status && input.progressPercent === undefined
      ? input.status
      : deriveStatusFromPercent(resolvedPercent);

  const chapter: ChapterRecord = {
    id: `ch-${input.subjectId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subjectId: input.subjectId,
    unit: input.unit.trim() || "Unit 01",
    title: input.title.trim(),
    status: resolvedStatus,
    progressPercent: resolvedPercent,
    notes: input.notes?.trim() ?? "",
    marksWeight: Math.max(0, Number(input.marksWeight) || 0),
    keyTopics:
      input.keyTopics && input.keyTopics.length > 0
        ? input.keyTopics
        : ["User-defined chapter"],
    isPlaceholder: false,
    academicYear: ACADEMIC_YEAR,
    order: maxOrder + 1,
    updatedAt: new Date().toISOString(),
  };

  const missions = createMissionsForChapter(chapter, {
    concepts: resolvedPercent >= 33,
    ncert: resolvedPercent >= 67,
    pyqs: resolvedPercent >= 100,
  });

  await targetDb.transaction("rw", [targetDb.chapters, targetDb.missions], async () => {
    await targetDb.chapters.put(chapter);
    await targetDb.missions.bulkPut(missions);
  });

  return chapter;
}

export async function updateChapter(
  chapterId: string,
  patch: {
    unit?: string;
    title?: string;
    status?: ChapterStatus;
    progressPercent?: number;
    marksWeight?: number;
    notes?: string;
    isPlaceholder?: boolean;
  },
  targetDb: StudyArcDatabase = db
): Promise<ChapterRecord | undefined> {
  return targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.missions],
    async () => {
      const current = await targetDb.chapters.get(chapterId);
      if (!current) return undefined;

      let nextPercent = current.progressPercent;
      let nextStatus = current.status;

      if (typeof patch.progressPercent === "number") {
        nextPercent = Math.max(0, Math.min(100, Math.round(patch.progressPercent)));
        nextStatus = deriveStatusFromPercent(nextPercent);
      } else if (patch.status && patch.status !== current.status) {
        nextStatus = patch.status;
        nextPercent = defaultPercentForStatus(patch.status);
      }

      const updated: ChapterRecord = {
        ...current,
        unit: patch.unit !== undefined ? patch.unit.trim() || current.unit : current.unit,
        title:
          patch.title !== undefined ? patch.title.trim() || current.title : current.title,
        marksWeight:
          patch.marksWeight !== undefined
            ? Math.max(0, Number(patch.marksWeight) || 0)
            : current.marksWeight,
        notes: patch.notes !== undefined ? patch.notes : current.notes,
        isPlaceholder:
          patch.isPlaceholder !== undefined
            ? patch.isPlaceholder
            : patch.title !== undefined && patch.title.trim() !== current.title
              ? false
              : current.isPlaceholder,
        status: nextStatus,
        progressPercent: nextPercent,
        updatedAt: new Date().toISOString(),
      };

      await targetDb.chapters.put(updated);
      return updated;
    }
  );
}

export async function deleteChapter(
  chapterId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.missions, targetDb.studySessions],
    async () => {
      await targetDb.chapters.delete(chapterId);
      await targetDb.missions.where("chapterId").equals(chapterId).delete();
      const affectedSessions = await targetDb.studySessions
        .where("chapterId")
        .equals(chapterId)
        .toArray();
      if (affectedSessions.length > 0) {
        await targetDb.studySessions.bulkPut(
          affectedSessions.map((session) => ({
            ...session,
            chapterId: UNAVAILABLE_CHAPTER_ID,
            chapterReferenceStatus: "unavailable",
          }))
        );
      }
    }
  );
}

export async function toggleMission(
  missionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [targetDb.missions, targetDb.chapters, targetDb.progress],
    async () => {
      const mission = await targetDb.missions.get(missionId);
      if (!mission) return;

      const nextCompleted = !mission.completed;
      const updatedMission: MissionRecord = {
        ...mission,
        completed: nextCompleted,
        completedAt: nextCompleted ? new Date().toISOString() : null,
      };
      await targetDb.missions.put(updatedMission);

      // Recalculate parent chapter progress from its missions
      const chapterMissions = await targetDb.missions
        .where("chapterId")
        .equals(mission.chapterId)
        .toArray();
      const totalMissions = chapterMissions.length || 3;
      const doneMissions = chapterMissions.filter((m) => m.completed).length;
      const nextPercent = Math.round((doneMissions / totalMissions) * 100);
      const nextStatus = deriveStatusFromPercent(nextPercent);

      const chapter = await targetDb.chapters.get(mission.chapterId);
      if (chapter) {
        await targetDb.chapters.put({
          ...chapter,
          progressPercent: nextPercent,
          status: nextStatus,
          updatedAt: new Date().toISOString(),
        });
      }

      const prog = (await targetDb.progress.get("main")) ?? createEmptyProgressRecord();
      const xpDelta = nextCompleted ? mission.xp : -mission.xp;
      const nextXp = Math.max(0, prog.xp + xpDelta);
      const streak = nextCompleted
        ? updateStreakFromProgress(prog)
        : { streakDays: prog.streakDays, lastStudyDate: prog.lastStudyDate };
      const subj = getSubjectById(mission.subjectId);

      const nextActivities = nextCompleted
        ? [
            {
              id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              label: `${subj.shortName} · ${mission.title}`,
              detail: chapter?.title ?? mission.chapterId,
              xp: mission.xp,
              timestamp: new Date().toISOString(),
            },
            ...prog.activities,
          ].slice(0, 30)
        : prog.activities;

      await targetDb.progress.put({
        ...prog,
        xp: nextXp,
        streakDays: streak.streakDays,
        lastStudyDate: streak.lastStudyDate,
        activities: nextActivities,
        updatedAt: new Date().toISOString(),
      });
    }
  );
}

export async function logStudySession(
  payload: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    minutes: number;
    notes: string;
  },
  targetDb: StudyArcDatabase = db
): Promise<StudySessionLog> {
  const earnedXp = Math.max(10, Math.round(payload.minutes) * 2);
  const completedAt = new Date().toISOString();
  let createdSession!: StudySessionLog;

  await targetDb.transaction(
    "rw",
    [targetDb.chapters, targetDb.studySessions, targetDb.progress],
    async () => {
      const chapter = await targetDb.chapters.get(payload.chapterId);
      const isLinked = Boolean(chapter && chapter.subjectId === payload.subjectId);
      const resolvedTitle =
        isLinked && chapter ? chapter.title : payload.chapterTitle;

      createdSession = {
        id: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subjectId: payload.subjectId,
        chapterId: isLinked && chapter ? chapter.id : UNAVAILABLE_CHAPTER_ID,
        chapterTitle: resolvedTitle,
        chapterReferenceStatus: isLinked ? "linked" : "unavailable",
        minutes: Math.max(1, Math.round(payload.minutes)),
        xpEarned: earnedXp,
        notes: payload.notes,
        completedAt,
      };

      await targetDb.studySessions.put(createdSession);
      const prog = (await targetDb.progress.get("main")) ?? createEmptyProgressRecord();
      const streak = updateStreakFromProgress(prog);
      const subj = getSubjectById(payload.subjectId);

      await targetDb.progress.put({
        ...prog,
        xp: prog.xp + earnedXp,
        streakDays: streak.streakDays,
        lastStudyDate: streak.lastStudyDate,
        activities: [
          {
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            label: `Focus Block · ${subj.shortName}`,
            detail: `${createdSession.minutes}m · ${resolvedTitle}`,
            xp: earnedXp,
            timestamp: completedAt,
          },
          ...prog.activities,
        ].slice(0, 30),
        updatedAt: new Date().toISOString(),
      });
    }
  );

  return createdSession;
}

export async function resetDatabaseToCleanPlaceholders(
  targetDb: StudyArcDatabase = db
): Promise<void> {
  const placeholders = buildPlaceholderChapters();
  const missions: MissionRecord[] = [];
  for (const ch of placeholders) {
    missions.push(...createMissionsForChapter(ch));
  }

  await targetDb.transaction(
    "rw",
    [targetDb.subjects, targetDb.chapters, targetDb.missions, targetDb.studySessions, targetDb.progress],
    async () => {
      await targetDb.subjects.clear();
      await targetDb.chapters.clear();
      await targetDb.missions.clear();
      await targetDb.studySessions.clear();
      await targetDb.progress.clear();

      await targetDb.subjects.bulkPut(SUBJECTS);
      await targetDb.chapters.bulkPut(placeholders);
      await targetDb.missions.bulkPut(missions);
      await targetDb.progress.put(createEmptyProgressRecord());
    }
  );
}

export async function exportBackupData(
  preferences: UserPreferences,
  targetDb: StudyArcDatabase = db
): Promise<StudyArcBackup> {
  const [subjects, chapters, missions, studySessions, progressRec] = await Promise.all([
    targetDb.subjects.orderBy("order").toArray(),
    targetDb.chapters.toArray(),
    targetDb.missions.toArray(),
    targetDb.studySessions.toArray(),
    targetDb.progress.get("main"),
  ]);

  const reconciledSessions = reconcileStudySessions(chapters, studySessions);

  return {
    schema: "study-arc-backup",
    version: 3,
    academicYear: ACADEMIC_YEAR,
    exportedAt: new Date().toISOString(),
    preferences,
    data: {
      subjects: subjects.length > 0 ? subjects : SUBJECTS,
      chapters,
      missions,
      studySessions: reconciledSessions,
      progress: progressRec ?? createEmptyProgressRecord(),
    },
  };
}

export function validateBackupPayload(
  raw: unknown
): { valid: true; backup: StudyArcBackup } | { valid: false; error: string } {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Backup file must be a valid JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schema !== "study-arc-backup") {
    return {
      valid: false,
      error: "Invalid backup schema. Expected 'study-arc-backup'.",
    };
  }
  if (typeof obj.version !== "number" || obj.version < 1 || obj.version > 3) {
    return {
      valid: false,
      error: "Unsupported backup version.",
    };
  }
  if (!obj.data || typeof obj.data !== "object") {
    return { valid: false, error: "Missing 'data' section in backup file." };
  }

  const data = obj.data as Record<string, unknown>;
  if (
    !Array.isArray(data.subjects) ||
    !Array.isArray(data.chapters) ||
    !Array.isArray(data.missions) ||
    !Array.isArray(data.studySessions)
  ) {
    return {
      valid: false,
      error:
        "Backup data must include subjects, chapters, missions, and studySessions arrays.",
    };
  }

  if (!data.progress || typeof data.progress !== "object") {
    return { valid: false, error: "Backup data is missing progress record." };
  }

  for (const ch of data.chapters) {
    if (!ch || typeof ch !== "object") {
      return { valid: false, error: "Invalid chapter entry in backup." };
    }
    const c = ch as Record<string, unknown>;
    if (
      typeof c.id !== "string" ||
      typeof c.title !== "string" ||
      !isValidSubjectId(String(c.subjectId))
    ) {
      return {
        valid: false,
        error: "Backup contains a chapter with invalid id, title, or subjectId.",
      };
    }
    if (!VALID_STATUSES.includes(c.status as ChapterStatus)) {
      return {
        valid: false,
        error: `Invalid chapter status '${String(c.status)}' in backup.`,
      };
    }
    if (
      typeof c.progressPercent !== "number" ||
      !Number.isFinite(c.progressPercent) ||
      c.progressPercent < 0 ||
      c.progressPercent > 100
    ) {
      return {
        valid: false,
        error: `Invalid progressPercent for chapter '${c.title}'.`,
      };
    }
  }

  for (const m of data.missions) {
    if (!m || typeof m !== "object") {
      return { valid: false, error: "Invalid mission entry in backup." };
    }
    const mission = m as Record<string, unknown>;
    if (
      typeof mission.id !== "string" ||
      typeof mission.chapterId !== "string" ||
      !isValidSubjectId(String(mission.subjectId)) ||
      !VALID_MISSION_KEYS.includes(mission.key as MissionKey)
    ) {
      return { valid: false, error: "Backup contains an invalid mission record." };
    }
  }

  for (const s of data.studySessions) {
    if (!s || typeof s !== "object") {
      return { valid: false, error: "Invalid study session entry in backup." };
    }
    const sess = s as Record<string, unknown>;
    if (
      typeof sess.id !== "string" ||
      !isValidSubjectId(String(sess.subjectId)) ||
      typeof sess.chapterId !== "string" ||
      typeof sess.chapterTitle !== "string" ||
      typeof sess.minutes !== "number" ||
      !Number.isFinite(sess.minutes) ||
      sess.minutes < 0 ||
      typeof sess.xpEarned !== "number" ||
      !Number.isFinite(sess.xpEarned) ||
      sess.xpEarned < 0
    ) {
      return { valid: false, error: "Backup contains an invalid study session." };
    }
    if (
      sess.chapterReferenceStatus !== undefined &&
      !VALID_CHAPTER_REF_STATUSES.includes(
        sess.chapterReferenceStatus as ChapterReferenceStatus
      )
    ) {
      return {
        valid: false,
        error: `Invalid chapterReferenceStatus '${String(sess.chapterReferenceStatus)}' in backup.`,
      };
    }
  }

  const prog = data.progress as Record<string, unknown>;
  if (typeof prog.xp !== "number" || prog.xp < 0 || typeof prog.streakDays !== "number" || prog.streakDays < 0) {
    return { valid: false, error: "Backup progress contains invalid XP or streak values." };
  }

  return { valid: true, backup: raw as StudyArcBackup };
}

export async function importBackupData(
  backup: StudyArcBackup,
  targetDb: StudyArcDatabase = db
): Promise<UserPreferences> {
  const normalizedSubjects =
    backup.data.subjects.length === SUBJECTS.length
      ? backup.data.subjects.map((s) => ({
          ...s,
          academicYear: s.academicYear || ACADEMIC_YEAR,
        }))
      : SUBJECTS;

  const normalizedChapters = backup.data.chapters.map((ch) => ({
    ...ch,
    academicYear: ch.academicYear || ACADEMIC_YEAR,
    progressPercent: Math.max(0, Math.min(100, Math.round(ch.progressPercent))),
    status: deriveStatusFromPercent(ch.progressPercent),
  }));

  const reconciledSessions = reconcileStudySessions(
    normalizedChapters,
    backup.data.studySessions
  );

  const normalizedProgress: ProgressRecord = {
    ...backup.data.progress,
    id: "main",
    schemaVersion: 3,
    activities: Array.isArray(backup.data.progress.activities)
      ? backup.data.progress.activities
      : [],
    updatedAt: new Date().toISOString(),
  };

  await targetDb.transaction(
    "rw",
    [targetDb.subjects, targetDb.chapters, targetDb.missions, targetDb.studySessions, targetDb.progress],
    async () => {
      await targetDb.subjects.clear();
      await targetDb.chapters.clear();
      await targetDb.missions.clear();
      await targetDb.studySessions.clear();
      await targetDb.progress.clear();

      await targetDb.subjects.bulkPut(normalizedSubjects);
      if (normalizedChapters.length > 0) {
        await targetDb.chapters.bulkPut(normalizedChapters);
      }
      if (backup.data.missions.length > 0) {
        await targetDb.missions.bulkPut(backup.data.missions);
      }
      if (reconciledSessions.length > 0) {
        await targetDb.studySessions.bulkPut(reconciledSessions);
      }
      await targetDb.progress.put(normalizedProgress);
    }
  );

  const prefs: UserPreferences = {
    dailyGoalMinutes:
      backup.preferences?.dailyGoalMinutes > 0
        ? backup.preferences.dailyGoalMinutes
        : 120,
    boardExamDate: backup.preferences?.boardExamDate || loadPreferences().boardExamDate,
    darkMode: Boolean(backup.preferences?.darkMode),
  };
  savePreferences(prefs);
  return prefs;
}
