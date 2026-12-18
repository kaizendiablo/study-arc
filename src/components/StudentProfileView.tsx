import React, { useMemo, useState } from "react";
import {
  Award,
  Edit3,
  Flame,
  Lock,
  Save,
  ShieldCheck,
  Target,
  User,
} from "lucide-react";
import type { CentralAcademicSnapshot } from "../academic/academicEngine";
import { getSubjectById } from "../data/curriculum";
import { updateStudentProfile } from "../db/studyArcDb";
import {
  PROFILE_AVATAR_PRESETS,
  computeExtendedAchievements,
  computeWeeklyConsistencyDays,
  getAvatarPreset,
  validateConfiguredSubjects,
} from "../profile/studentProfileService";
import type {
  AcademicProgressionHistoryRecord,
  AdaptiveChapterState,
  ChapterRecord,
  ProgressRecord,
  QuestionAttemptRecord,
  RevisionItemRecord,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
  XpTransactionRecord,
} from "../types";
import { getRankForXp, toLocalIsoDate } from "../utils/gamification";
import { getSubjectVisualTheme } from "../utils/subjectTheme";
import { getPlayerLevelInfo } from "../utils/xpEngine";
import { RankEmblem } from "./RankEmblem";

interface StudentProfileViewProps {
  snapshot: CentralAcademicSnapshot;
  subjects: SubjectRecord[];
  sessions: StudySessionLog[];
  revisions: RevisionItemRecord[];
  attempts: QuestionAttemptRecord[];
  xpTransactions: XpTransactionRecord[];
  progressionHistory: AcademicProgressionHistoryRecord[];
  progress: ProgressRecord;
  streakDays: number;
  longestStreakDays: number;
  onPracticeChapter: (chapter: ChapterRecord) => void;
  onOpenAcademicLevelView: () => void;
}

export const StudentProfileView: React.FC<StudentProfileViewProps> = ({
  snapshot,
  subjects,
  sessions,
  revisions,
  attempts,
  xpTransactions,
  progressionHistory,
  progress,
  streakDays,
  longestStreakDays,
  onPracticeChapter,
  onOpenAcademicLevelView,
}) => {
  const { profile, progression, subjectSummaries, chapterList, practiceSummary } =
    snapshot;

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(profile.name);
  const [draftAvatarId, setDraftAvatarId] = useState(profile.avatarId);
  const [draftGoal, setDraftGoal] = useState(profile.targetExamGoal);
  const [draftMinutes, setDraftMinutes] = useState(profile.dailyAvailableMinutes);
  const [draftPreferred, setDraftPreferred] = useState<SubjectId[]>(
    profile.preferredSubjects
  );
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const [chapterSubjectFilter, setChapterSubjectFilter] = useState<
    SubjectId | "all"
  >("all");
  const [chapterStateFilter, setChapterStateFilter] = useState<
    AdaptiveChapterState | "all"
  >("all");

  const avatar = getAvatarPreset(profile.avatarId);
  const rank = getRankForXp(progress.xp);
  const playerLevel = getPlayerLevelInfo(progress.xp);

  const totalFocusMinutes = useMemo(
    () => sessions.reduce((s, x) => s + x.minutes, 0),
    [sessions]
  );

  const completedRevisionsCount = useMemo(
    () => revisions.reduce((s, r) => s + r.history.length, 0),
    [revisions]
  );

  const consistency = useMemo(
    () =>
      computeWeeklyConsistencyDays(
        sessions,
        attempts,
        revisions,
        snapshot.todayIso
      ),
    [sessions, attempts, revisions, snapshot.todayIso]
  );

  const achievements = useMemo(
    () =>
      computeExtendedAchievements({
        academicLevel: progression.currentLevel,
        rpgXp: progress.xp,
        streakDays,
        longestStreakDays,
        totalQuestionsAttempted: practiceSummary.totalQuestionsAttempted,
        overallAccuracyPercent: practiceSummary.overallAccuracyPercent,
        completedRevisionsCount,
        masteredChaptersCount: chapterList.filter(
          (c) => c.chapter.status === "Mastered"
        ).length,
      }),
    [
      progression.currentLevel,
      progress.xp,
      streakDays,
      longestStreakDays,
      practiceSummary.totalQuestionsAttempted,
      practiceSummary.overallAccuracyPercent,
      completedRevisionsCount,
      chapterList,
    ]
  );

  const filteredChapterTiles = useMemo(
    () =>
      chapterList.filter((ev) => {
        if (
          chapterSubjectFilter !== "all" &&
          ev.chapter.subjectId !== chapterSubjectFilter
        ) {
          return false;
        }
        if (
          chapterStateFilter !== "all" &&
          ev.adaptiveState !== chapterStateFilter
        ) {
          return false;
        }
        return true;
      }),
    [chapterList, chapterSubjectFilter, chapterStateFilter]
  );

  const handleOpenEdit = () => {
    setDraftName(profile.name);
    setDraftAvatarId(profile.avatarId);
    setDraftGoal(profile.targetExamGoal);
    setDraftMinutes(profile.dailyAvailableMinutes);
    setDraftPreferred(profile.preferredSubjects);
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateStudentProfile({
      name: draftName.trim() || "Class 12 Scholar",
      avatarId: draftAvatarId,
      targetExamGoal: draftGoal.trim() || "CBSE Board Readiness",
      dailyAvailableMinutes: draftMinutes,
      preferredSubjects: validateConfiguredSubjects(draftPreferred),
    });
    setEditing(false);
    setSavedToast("Saved student identity locally in IndexedDB.");
  };

  return (
    <div className="space-y-6">
      {/* Section A: Personal Academic Identity */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center border shrink-0"
              style={{
                borderColor: `${avatar.accentHex}66`,
                background: `linear-gradient(135deg, ${avatar.accentHex}22, ${avatar.secondaryHex}18)`,
              }}
            >
              <User className="w-7 h-7" style={{ color: avatar.accentHex }} />
            </div>

            <div className="space-y-1">
              <div className="text-xs font-mono text-sky-700 dark:text-sky-400">
                {profile.classLevel} · {profile.board} · {profile.academicYear} · Local Profile (Offline Only)
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
                {profile.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Goal: {profile.targetExamGoal} · Daily Study Budget:{" "}
                <span className="font-mono tabular-nums font-semibold">
                  {profile.dailyAvailableMinutes}m
                </span>{" "}
                · Priority:{" "}
                {profile.preferredSubjects
                  .map((id) => getSubjectById(id, subjects).shortName)
                  .join(", ")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => (editing ? setEditing(false) : handleOpenEdit())}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 self-start md:self-auto"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{editing ? "Cancel Edit" : "Edit Identity & Goals"}</span>
          </button>
        </div>

        {savedToast ? (
          <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/70 text-xs text-sky-900 dark:text-sky-200">
            {savedToast}
          </div>
        ) : null}

        {editing ? (
          <form
            onSubmit={handleSaveProfile}
            className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Target Exam Goal
                </label>
                <input
                  type="text"
                  value={draftGoal}
                  onChange={(e) => setDraftGoal(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Daily Available Minutes
                </label>
                <input
                  type="number"
                  min={25}
                  max={480}
                  step={15}
                  value={draftMinutes}
                  onChange={(e) =>
                    setDraftMinutes(Number(e.target.value) || 120)
                  }
                  className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Avatar Crest Preset
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {PROFILE_AVATAR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDraftAvatarId(preset.id)}
                      className={`p-2 rounded-lg border text-left text-[11px] ${
                        draftAvatarId === preset.id
                          ? "border-sky-500 bg-sky-500/12 font-semibold"
                          : "border-slate-200 dark:border-slate-800"
                      }`}
                    >
                      <span
                        className="inline-block w-2.5 h-2.5 rounded-full mr-1.5"
                        style={{ backgroundColor: preset.accentHex }}
                      />
                      {preset.label.split(" ")[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5">
                  Preferred Priority Subjects
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {subjects.map((s) => {
                    const checked = draftPreferred.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex items-center gap-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setDraftPreferred((prev) =>
                              checked
                                ? prev.filter((id) => id !== s.id)
                                : [...prev, s.id]
                            )
                          }
                          className="accent-sky-600"
                        />
                        <span>{s.shortName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Local Profile</span>
              </button>
            </div>
          </form>
        ) : null}
      </section>

      {/* Sections B & C: RPG Identity vs Hybrid Academic Identity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
              RPG Progression Identity
            </h3>
            <Flame className="w-4 h-4 text-amber-500" />
          </div>

          <div className="flex items-center gap-4">
            <RankEmblem level={rank.level} size={52} />
            <div className="space-y-1 flex-1 min-w-0">
              <div className="text-xs font-mono text-sky-700 dark:text-sky-400">
                RPG Level {playerLevel.level} · Tier {rank.level}
              </div>
              <div className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {rank.title}
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {progress.xp} Total XP · {streakDays}d active streak (Best {longestStreakDays}d)
              </div>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Recent XP Ledger ({xpTransactions.length} verified entries)
            </div>
            {xpTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No XP entries yet.
              </p>
            ) : (
              <div className="space-y-1.5">
                {xpTransactions.slice(0, 4).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300"
                  >
                    <span className="truncate">
                      {tx.label} ({toLocalIsoDate(tx.createdAt)})
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        tx.amount < 0 ? "text-rose-500" : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {tx.amount < 0 ? tx.amount : `+${tx.amount}`} XP
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="lg:col-span-6 bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
              Hybrid Academic Standing
            </h3>
            <ShieldCheck className="w-4 h-4 text-sky-500" />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Academic Level</div>
              <div className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                Lv.{progression.currentLevel} · {progression.currentRule.title}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Demonstrated Mastery</div>
              <div className="font-mono tabular-nums text-base font-bold text-sky-700 dark:text-sky-400 mt-0.5">
                {progression.demonstratedMasteryPercent !== null
                  ? `${progression.demonstratedMasteryPercent}%`
                  : "Not enough data"}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">Syllabus Completion</div>
              <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {progression.syllabusCompletionPercent}%
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              {progression.nextRule
                ? `${progression.remainingRequirements.length} requirement(s) left for Level ${progression.nextRule.level} (${progression.nextRule.title}).`
                : "Top Master Academic Tier qualified."}
              {progressionHistory.length > 0
                ? ` · ${progressionHistory.length} promotion(s) logged.`
                : ""}
            </span>
            <button
              type="button"
              onClick={onOpenAcademicLevelView}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white whitespace-nowrap shrink-0"
            >
              Inspect Level Requirements
            </button>
          </div>
        </section>
      </div>

      {/* Section F: Performance Statistics */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Questions Attempted
          </div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-50 mt-1">
            {practiceSummary.totalQuestionsAttempted}
          </div>
        </div>
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Overall Accuracy
          </div>
          <div className="font-mono tabular-nums text-xl font-bold text-sky-700 dark:text-sky-400 mt-1">
            {practiceSummary.overallAccuracyPercent !== null
              ? `${practiceSummary.overallAccuracyPercent}%`
              : "Not enough data"}
          </div>
        </div>
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Weekly Consistency
          </div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-50 mt-1">
            {consistency.activeDays} / 7 days
          </div>
        </div>
        <div className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Total Focus Logged
          </div>
          <div className="font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-slate-50 mt-1">
            {totalFocusMinutes}m
          </div>
        </div>
      </section>

      {/* Section D: Subject Tiles */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Subject Readiness & Evidence Tiles
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {subjectSummaries.map((sum) => {
            const theme = getSubjectVisualTheme(sum.subject.id);
            return (
              <div
                key={sum.subject.id}
                className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-semibold ${theme.textClass}`}>
                    {sum.subject.name}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {sum.masteredChapters}/{sum.totalChapters} mastered
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                  <div>
                    <span className="text-slate-500 block text-[11px]">Syllabus</span>
                    <span className="font-semibold">
                      {sum.syllabusCompletionPercent}%
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Mastery</span>
                    <span className="font-semibold text-sky-700 dark:text-sky-400">
                      {sum.demonstratedMasteryPercent !== null
                        ? `${sum.demonstratedMasteryPercent}%`
                        : "Not enough data"}
                    </span>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {sum.totalQuestionsAttempted} Qs attempted ·{" "}
                  {sum.focusMinutes}m focus · {sum.lockedChapters} locked
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section E: Chapter Progression Tiles */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Chapter Progression Matrix
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Adaptive state, evidence-backed mastery, revision status, and next action
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={chapterSubjectFilter}
              onChange={(e) =>
                setChapterSubjectFilter(e.target.value as SubjectId | "all")
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All Subjects</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>
            <select
              value={chapterStateFilter}
              onChange={(e) =>
                setChapterStateFilter(
                  e.target.value as AdaptiveChapterState | "all"
                )
              }
              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="all">All States</option>
              <option value="Locked">Locked</option>
              <option value="Available">Available</option>
              <option value="Learning">Learning</option>
              <option value="Practising">Practising</option>
              <option value="Revision Due">Revision Due</option>
              <option value="Mastered">Mastered</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredChapterTiles.map((ev) => {
            const subj = getSubjectById(ev.chapter.subjectId, subjects);
            const rec = snapshot.recommendationMap.get(ev.chapter.id);
            return (
              <div
                key={ev.chapter.id}
                className="p-3.5 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-2 flex flex-col justify-between"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-slate-500">{subj.shortName}</span>
                    <span
                      className={
                        ev.adaptiveState === "Locked"
                          ? "text-amber-600 dark:text-amber-400 font-semibold"
                          : ev.adaptiveState === "Revision Due"
                            ? "text-rose-600 dark:text-rose-400 font-semibold"
                            : "text-sky-600 dark:text-sky-400 font-semibold"
                      }
                    >
                      {ev.adaptiveState}
                    </span>
                  </div>
                  <div className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                    {ev.chapter.title}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500">
                    Mastery:{" "}
                    {ev.masteryScore !== null
                      ? `${ev.masteryScore}% (${ev.confidence})`
                      : "Not enough data"}{" "}
                    ·{" "}
                    {ev.overdueRevisionDays > 0
                      ? `Rev overdue ${ev.overdueRevisionDays}d`
                      : ev.revisionDueToday
                        ? "Rev due today"
                        : ev.lastRevisionDate
                          ? `Rev ${ev.lastRevisionDate}`
                          : "No rev yet"}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onPracticeChapter(ev.chapter)}
                  className="inline-flex items-center justify-between gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800"
                >
                  <span>
                    {rec
                      ? `Practise ${rec.recommendedQuestionCount} Qs`
                      : "Practise"}
                  </span>
                  <Target className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section G: Achievements across all 5 categories */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Achievements & Academic Honours
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Earned strictly from verified IndexedDB study, practice, revision, and level milestones
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
            {achievements.filter((a) => a.unlocked).length}/{achievements.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {achievements.map((ach) => (
            <div
              key={ach.id}
              className={`p-3.5 rounded-xl border space-y-1.5 ${
                ach.unlocked
                  ? "bg-amber-500/8 border-amber-500/40"
                  : "bg-slate-50/80 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800 opacity-80"
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-500">{ach.category}</span>
                {ach.unlocked ? (
                  <Award className="w-3.5 h-3.5 text-amber-500" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                )}
              </div>
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {ach.title}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {ach.criteria}
              </div>
              <div className="font-mono tabular-nums text-[11px] font-medium text-sky-700 dark:text-sky-400">
                {ach.progressLabel}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
