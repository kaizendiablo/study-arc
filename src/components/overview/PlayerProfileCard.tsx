import React from "react";
import { ACADEMIC_YEAR } from "../../data/curriculum";
import type {
  CurriculumMetaRecord,
  ProgressRecord,
} from "../../types";
import type { RankTier } from "../../utils/gamification";
import type { PlayerLevelInfo } from "../../utils/xpEngine";
import { ArcGauge } from "../ArcGauge";
import { RankEmblem } from "../RankEmblem";

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

interface PlayerProfileCardProps {
  profileName: string;
  curriculumMeta?: CurriculumMetaRecord;
  progress: ProgressRecord;
  rank: RankTier;
  nextRank: RankTier | null;
  levelInfo: PlayerLevelInfo;
  readiness: number;
  totalMasteredChapters: number;
  activeChapterCount: number;
  todayMinutes: number;
  weeklyTotalMinutes: number;
  totalFocusMinutes: number;
}

export const PlayerProfileCard: React.FC<PlayerProfileCardProps> = ({
  profileName,
  curriculumMeta,
  progress,
  rank,
  nextRank,
  levelInfo,
  readiness,
  totalMasteredChapters,
  activeChapterCount,
  todayMinutes,
  weeklyTotalMinutes,
  totalFocusMinutes,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
      {/* Left: Greeting + Level, Rank & Animated XP Progression */}
      <div className="lg:col-span-7 space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-sky-700 dark:text-sky-400">
            {curriculumMeta?.academicYear || ACADEMIC_YEAR} Academic Command
            Centre · Offline IndexedDB
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
            {getTimeGreeting()}, {profileName || rank.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
            Execute your daily study tasks, build real focus streaks, and track
            demonstrated mastery across all six Class 12 subjects.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-4 pt-1">
          <div className="flex items-center gap-3.5 shrink-0">
            <RankEmblem level={rank.level} size={48} />
            <div>
              <div className="text-xs font-mono tabular-nums font-medium text-sky-700 dark:text-sky-400">
                Level {levelInfo.level} · Tier {rank.level}
              </div>
              <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {rank.title} · {rank.subtitle}
              </div>
            </div>
          </div>

          <div className="flex-1 min-w-0 sm:pl-4 sm:border-l border-slate-200 dark:border-slate-800/90 space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                {progress.xp} XP
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {levelInfo.xpNeededForNext} XP to Lv.{levelInfo.level + 1}
                {nextRank
                  ? ` · ${Math.max(0, nextRank.minXp - progress.xp)} XP to ${nextRank.title}`
                  : ""}
              </span>
            </div>
            <div className="w-full h-2 bg-slate-100 dark:bg-slate-900/90 rounded-full overflow-hidden border border-slate-200/70 dark:border-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 via-violet-500 to-amber-400 transition-[width] duration-500 ease-out"
                style={{ width: `${levelInfo.progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Right: Overall Board Arc Gauge */}
      <div className="lg:col-span-5 flex flex-col sm:flex-row lg:justify-end items-center gap-6 lg:border-l border-slate-200/80 dark:border-slate-800/80 lg:pl-8">
        <ArcGauge
          percent={readiness}
          size={146}
          strokeWidth={11}
          accentHex="#38BDF8"
          secondaryHex="#8B5CF6"
          showTicks
          label={`${readiness}%`}
          sublabel="Board Arc"
          valueClassName="font-mono tabular-nums font-bold text-2xl text-slate-900 dark:text-slate-50 leading-none"
        />
        <div className="space-y-2.5 text-center sm:text-left">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Chapters Mastered
            </div>
            <div className="font-mono tabular-nums text-lg font-semibold text-slate-900 dark:text-slate-100">
              {totalMasteredChapters} / {activeChapterCount}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Focus Today / Week / Total
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-sky-700 dark:text-sky-400">
              {todayMinutes}m / {weeklyTotalMinutes}m / {totalFocusMinutes}m
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
