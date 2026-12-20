import React from "react";
import { Calendar, Flame, Trophy } from "lucide-react";
import type { UserPreferences } from "../../types";
import type {
  calculateStudyStreak,
  getWeeklyFocusMinutes,
} from "../../utils/streakEngine";

interface DailyFocusSummaryProps {
  daysLeft: number;
  preferences: UserPreferences;
  todayMinutes: number;
  dailyGoalPct: number;
  dailyGoalClaimed: boolean;
  weeklyFocus: ReturnType<typeof getWeeklyFocusMinutes>;
  weeklyGoalTarget: number;
  weeklyGoalPct: number;
  weeklyGoalClaimed: boolean;
  maxWeeklyMinutes: number;
  streakMinMinutes: number;
  streakResult: ReturnType<typeof calculateStudyStreak>;
  onUpdateExamDate: (date: string) => void;
  onUpdateDailyGoal: (minutes: number) => void;
  onUpdateStreakMinMinutes: (minutes: number) => void;
}

export const DailyFocusSummary: React.FC<DailyFocusSummaryProps> = ({
  daysLeft,
  preferences,
  todayMinutes,
  dailyGoalPct,
  dailyGoalClaimed,
  weeklyFocus,
  weeklyGoalTarget,
  weeklyGoalPct,
  weeklyGoalClaimed,
  maxWeeklyMinutes,
  streakMinMinutes,
  streakResult,
  onUpdateExamDate,
  onUpdateDailyGoal,
  onUpdateStreakMinMinutes,
}) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-5 border-t border-slate-200/80 dark:border-slate-800/80">
      {/* Board Countdown */}
      <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Board Countdown</span>
          <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
        </div>
        <div className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
          {daysLeft} days
        </div>
        <div className="space-y-1">
          <label className="block">
            <span className="sr-only">Target Board Exam Date</span>
            <input
              type="date"
              value={preferences.boardExamDate}
              onChange={(e) => e.target.value && onUpdateExamDate(e.target.value)}
              className="w-full text-xs font-mono text-slate-700 dark:text-slate-300 bg-transparent border-b border-slate-300 dark:border-slate-700 py-1 focus:outline-none focus:border-sky-500"
            />
          </label>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Custom target date · verify official CBSE datesheet
          </p>
        </div>
      </div>

      {/* Daily & Weekly Study Goals + 7-Day Activity Bars */}
      <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Today&apos;s & Weekly Goals</span>
          <Trophy className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
            {todayMinutes} / {preferences.dailyGoalMinutes}m
          </span>
          <select
            aria-label="Daily focus goal minutes"
            value={preferences.dailyGoalMinutes}
            onChange={(e) => onUpdateDailyGoal(Number(e.target.value))}
            className="bg-transparent border-b border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-sky-500"
          >
            <option value={60}>60m</option>
            <option value={90}>90m</option>
            <option value={120}>120m</option>
            <option value={180}>180m</option>
            <option value={240}>240m</option>
          </select>
        </div>

        <div className="space-y-1 text-[11px] font-mono tabular-nums">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>
              Daily ({dailyGoalPct}%){" "}
              {dailyGoalClaimed ? "· +50 XP claimed" : "· +50 XP goal"}
            </span>
            <span
              className={
                weeklyGoalClaimed
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-slate-500 dark:text-slate-400"
              }
            >
              Week: {weeklyFocus.totalMinutes}/{weeklyGoalTarget}m (
              {weeklyGoalPct}%)
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-violet-500 transition-[width] duration-500"
              style={{ width: `${dailyGoalPct}%` }}
            />
          </div>
        </div>

        {/* Mon-Sun real focus bar chart */}
        <div className="pt-1">
          <div className="flex items-end justify-between gap-1.5 h-8">
            {weeklyFocus.dailyBreakdown.map((day) => {
              const barPct =
                day.minutes === 0
                  ? 8
                  : Math.max(
                      16,
                      Math.round((day.minutes / maxWeeklyMinutes) * 100)
                    );
              return (
                <div
                  key={day.iso}
                  title={`${day.iso}: ${day.minutes}m`}
                  className="flex-1 flex flex-col items-center justify-end gap-1 h-full"
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-sm transition-[height] duration-300 ${
                        day.minutes > 0
                          ? day.isToday
                            ? "bg-gradient-to-t from-sky-500 to-violet-400"
                            : "bg-sky-500/60 dark:bg-sky-400/55"
                          : "bg-slate-200 dark:bg-slate-800"
                      }`}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Real Study Streak Matrix */}
      <div className="rounded-xl p-4 bg-slate-50/90 dark:bg-[#080D1B]/85 border border-slate-200/80 dark:border-slate-800/90 space-y-2.5">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>Study Streak (Min {streakMinMinutes}m/day)</span>
          <Flame className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-slate-50">
              {streakResult.currentStreak}{" "}
              {streakResult.currentStreak === 1 ? "day" : "days"}
            </span>
            <span className="ml-2 font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
              Best: {streakResult.longestStreak}d
            </span>
          </div>
          <select
            aria-label="Minimum daily focus minutes for streak"
            value={streakMinMinutes}
            onChange={(e) => onUpdateStreakMinMinutes(Number(e.target.value))}
            className="bg-transparent border-b border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-700 dark:text-slate-300 focus:outline-none focus:border-sky-500"
          >
            <option value={15}>15m min</option>
            <option value={25}>25m min</option>
            <option value={45}>45m min</option>
            <option value={60}>60m min</option>
          </select>
        </div>
        <div className="text-[11px] font-medium">
          {streakResult.todayQualified ? (
            <span className="text-amber-600 dark:text-amber-400">
              Today qualified ({todayMinutes}/{streakMinMinutes}m)
            </span>
          ) : (
            <span className="text-slate-500 dark:text-slate-400">
              {todayMinutes}/{streakMinMinutes}m logged today toward streak
            </span>
          )}
        </div>
        <div className="grid grid-cols-7 gap-1.5 pt-0.5">
          {weeklyFocus.dailyBreakdown.map((day) => {
            const qualified = streakResult.qualifyingDates.has(day.iso);
            return (
              <div
                key={day.iso}
                title={`${day.iso}: ${day.minutes}m`}
                className="flex flex-col items-center gap-1"
              >
                <div
                  className={`w-full h-3 rounded-sm border transition-colors ${
                    qualified
                      ? "bg-amber-500/85 dark:bg-amber-400/85 border-amber-400/60"
                      : day.minutes > 0
                        ? "bg-sky-500/35 dark:bg-sky-400/30 border-sky-400/40"
                        : day.isToday
                          ? "bg-slate-200/80 dark:bg-slate-800/90 border-sky-500/50"
                          : "bg-slate-200/60 dark:bg-slate-800/70 border-transparent"
                  }`}
                />
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {day.label.slice(0, 1)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
