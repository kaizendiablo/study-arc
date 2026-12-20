import { getSubjectById } from "../data/curriculum";
import type {
  FocusMode,
  MissionRecord,
  StudySessionLog,
  UserPreferences,
  XpSourceType,
  XpTransactionRecord,
} from "../types";
import {
  deriveStatusFromPercent,
  getTodayIso,
  loadPreferences,
  toLocalIsoDate,
} from "../utils/gamification";
import { calculateFocusSessionXp, REWARD_RULES } from "../utils/xpEngine";
import {
  calculateStudyStreak,
  getWeeklyFocusMinutes,
} from "../utils/streakEngine";
import {
  createEmptyProgressRecord,
  UNAVAILABLE_CHAPTER_ID,
} from "./helpers";
import { db, type StudyArcDatabase } from "./schema";

export async function grantUniqueXpInTx(
  targetDb: StudyArcDatabase,
  params: {
    sourceKey: string;
    sourceType: XpSourceType;
    amount: number;
    label: string;
    detail: string;
    timestamp?: string;
  }
): Promise<{ awarded: boolean; amount: number; transaction?: XpTransactionRecord }> {
  const safeAmount = Math.max(0, Math.round(params.amount));
  if (safeAmount <= 0) return { awarded: false, amount: 0 };

  const existing = await targetDb.xpTransactions
    .where("sourceKey")
    .equals(params.sourceKey)
    .first();
  if (existing) {
    return { awarded: false, amount: 0, transaction: existing };
  }

  const createdAt = params.timestamp ?? new Date().toISOString();
  const txRecord: XpTransactionRecord = {
    id: `tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceKey: params.sourceKey,
    sourceType: params.sourceType,
    amount: safeAmount,
    label: params.label,
    detail: params.detail,
    createdAt,
  };
  await targetDb.xpTransactions.put(txRecord);

  const prog = (await targetDb.progress.get("main")) ?? createEmptyProgressRecord();
  await targetDb.progress.put({
    ...prog,
    xp: prog.xp + safeAmount,
    activities: [
      {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: params.label,
        detail: params.detail,
        xp: safeAmount,
        timestamp: createdAt,
      },
      ...prog.activities,
    ].slice(0, 40),
    updatedAt: new Date().toISOString(),
  });

  return { awarded: true, amount: safeAmount, transaction: txRecord };
}

export async function syncStreakAndGoalsInTx(
  targetDb: StudyArcDatabase,
  preferencesOverride?: UserPreferences,
  todayIsoOverride?: string
): Promise<void> {
  const prefs = preferencesOverride ?? loadPreferences();
  const todayIso = todayIsoOverride ?? getTodayIso();
  const [sessions, prog] = await Promise.all([
    targetDb.studySessions.toArray(),
    targetDb.progress.get("main"),
  ]);

  const currentProg = prog ?? createEmptyProgressRecord();
  const streak = calculateStudyStreak({
    sessions,
    minDailyMinutes: prefs.streakMinMinutes ?? 25,
    todayIso,
    previousLongestStreak: currentProg.longestStreakDays ?? currentProg.streakDays,
  });

  await targetDb.progress.put({
    ...currentProg,
    streakDays: streak.currentStreak,
    longestStreakDays: streak.longestStreak,
    lastStudyDate: streak.lastQualifiedDate ?? currentProg.lastStudyDate,
    updatedAt: new Date().toISOString(),
  });

  if (streak.todayMinutes >= prefs.dailyGoalMinutes) {
    await grantUniqueXpInTx(targetDb, {
      sourceKey: `daily_goal:${todayIso}`,
      sourceType: "daily_goal",
      amount: REWARD_RULES.dailyStudyGoalXp,
      label: "Daily Study Goal Complete",
      detail: `${streak.todayMinutes}/${prefs.dailyGoalMinutes}m on ${todayIso}`,
    });
  }

  const weekly = getWeeklyFocusMinutes(sessions, todayIso);
  const weeklyTarget =
    prefs.dailyGoalMinutes * REWARD_RULES.weeklyGoalDaysMultiplier;
  if (weekly.totalMinutes >= weeklyTarget) {
    await grantUniqueXpInTx(targetDb, {
      sourceKey: `weekly_goal:${weekly.weekStartIso}`,
      sourceType: "weekly_goal",
      amount: REWARD_RULES.weeklyStudyGoalXp,
      label: "Weekly Study Goal Complete",
      detail: `${weekly.totalMinutes}/${weeklyTarget}m (Week of ${weekly.weekStartIso})`,
    });
  }
}

export async function toggleMission(
  missionId: string,
  targetDb: StudyArcDatabase = db
): Promise<void> {
  await targetDb.transaction(
    "rw",
    [targetDb.missions, targetDb.chapters, targetDb.progress, targetDb.xpTransactions],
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

      if (nextCompleted) {
        const subj = getSubjectById(mission.subjectId);
        await grantUniqueXpInTx(targetDb, {
          sourceKey: `mission:${mission.id}`,
          sourceType: "chapter_mission",
          amount: mission.xp,
          label: `${subj.shortName} · ${mission.title}`,
          detail: chapter?.title ?? mission.chapterId,
        });
      }
    }
  );
}

export async function logStudySession(
  payload: {
    subjectId: StudySessionLog["subjectId"];
    chapterId: string;
    chapterTitle: string;
    minutes: number;
    plannedMinutes?: number;
    mode?: Exclude<FocusMode, "short_break" | "long_break">;
    notes: string;
    sessionKey?: string;
    completedAt?: string;
  },
  preferencesOverride?: UserPreferences,
  targetDb: StudyArcDatabase = db
): Promise<StudySessionLog | null> {
  const actualMinutes = Math.round(payload.minutes);
  // Only completed focus blocks (>= 1 full minute) count toward stats and XP
  if (!Number.isFinite(actualMinutes) || actualMinutes < 1) {
    return null;
  }

  const earnedXp = calculateFocusSessionXp({
    minutes: actualMinutes,
    mode: payload.mode,
  });
  const completedAt = payload.completedAt ?? new Date().toISOString();
  const sessionId =
    payload.sessionKey ??
    `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let createdSession: StudySessionLog | null = null;

  await targetDb.transaction(
    "rw",
    [
      targetDb.chapters,
      targetDb.studySessions,
      targetDb.progress,
      targetDb.xpTransactions,
    ],
    async () => {
      // Idempotency guard if same sessionKey is submitted twice
      const existingSess = await targetDb.studySessions.get(sessionId);
      if (existingSess) {
        createdSession = existingSess;
        return;
      }

      const chapter = await targetDb.chapters.get(payload.chapterId);
      const isLinked = Boolean(chapter && chapter.subjectId === payload.subjectId);
      const resolvedTitle =
        isLinked && chapter ? chapter.title : payload.chapterTitle;

      createdSession = {
        id: sessionId,
        subjectId: payload.subjectId,
        chapterId: isLinked && chapter ? chapter.id : UNAVAILABLE_CHAPTER_ID,
        chapterTitle: resolvedTitle,
        chapterReferenceStatus: isLinked ? "linked" : "unavailable",
        mode: payload.mode ?? "custom",
        plannedMinutes: payload.plannedMinutes ?? actualMinutes,
        minutes: actualMinutes,
        xpEarned: earnedXp,
        notes: payload.notes,
        completedAt,
      };

      await targetDb.studySessions.put(createdSession);
      const subj = getSubjectById(payload.subjectId);
      await grantUniqueXpInTx(targetDb, {
        sourceKey: `session:${sessionId}`,
        sourceType: "focus_session",
        amount: earnedXp,
        label: `Focus Block · ${subj.shortName}`,
        detail: `${actualMinutes}m · ${resolvedTitle}`,
        timestamp: completedAt,
      });

      const resolvedDay = payload.completedAt
        ? toLocalIsoDate(payload.completedAt) || undefined
        : undefined;
      await syncStreakAndGoalsInTx(
        targetDb,
        preferencesOverride,
        resolvedDay
      );
    }
  );

  return createdSession;
}
