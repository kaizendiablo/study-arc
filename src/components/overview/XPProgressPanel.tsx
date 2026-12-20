import React from "react";
import { Award, BookOpen, Lock } from "lucide-react";
import type { AchievementBadge } from "../../utils/gamification";

export interface LedgerDisplayEntry {
  id: string;
  label: string;
  detail: string;
  xp: number;
}

interface XPProgressPanelProps {
  achievements: AchievementBadge[];
  unlockedCount: number;
  xpTransactionCount: number;
  recentLedger: LedgerDisplayEntry[];
}

export const XPProgressPanel: React.FC<XPProgressPanelProps> = ({
  achievements,
  unlockedCount,
  xpTransactionCount,
  recentLedger,
}) => {
  return (
    <div className="lg:col-span-5 space-y-6">
      {/* Achievement Medallions */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Command Honours
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Milestones unlocked from your real study records
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs font-semibold text-amber-600 dark:text-amber-400">
            {unlockedCount}/{achievements.length}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {achievements.map((badge) => (
            <div
              key={badge.id}
              className={`p-3 rounded-xl border transition-colors flex items-start gap-3 ${
                badge.unlocked
                  ? "bg-amber-500/8 dark:bg-amber-400/10 border-amber-500/35 dark:border-amber-400/35"
                  : "bg-slate-50/80 dark:bg-[#080D1B]/70 border-slate-200/80 dark:border-slate-800/80 opacity-80"
              }`}
            >
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                  badge.unlocked
                    ? "bg-amber-500/15 border-amber-400/50 text-amber-600 dark:text-amber-400"
                    : "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-400"
                }`}
              >
                {badge.unlocked ? (
                  <Award className="w-4 h-4" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {badge.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {badge.criteria}
                </div>
                <div
                  className={`font-mono tabular-nums text-[10px] font-medium mt-1 ${
                    badge.unlocked
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {badge.progressLabel}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Auditable XP Ledger */}
      <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Auditable XP History
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Unique reward transactions stored in IndexedDB
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
            {xpTransactionCount} entries
          </span>
        </div>

        {recentLedger.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            <BookOpen className="w-5 h-5 mx-auto mb-2 text-slate-400" />
            No XP transactions yet. Complete a task, mission, revision, or focus
            session to earn XP.
          </div>
        ) : (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {recentLedger.map((item) => (
              <div
                key={item.id}
                className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                    {item.label}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.detail}
                  </p>
                </div>
                <span
                  className={`font-mono tabular-nums text-xs font-semibold whitespace-nowrap shrink-0 ${
                    item.xp < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-amber-700 dark:text-amber-400"
                  }`}
                >
                  {item.xp < 0 ? `${item.xp} XP` : `+${item.xp} XP`}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
