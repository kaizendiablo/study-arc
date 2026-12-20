import React from "react";
import { Check } from "lucide-react";
import { toggleMission } from "../../db/studyArcDb";
import type { MissionRecord } from "../../types";

interface MissionListProps {
  missions: MissionRecord[];
}

export const MissionList: React.FC<MissionListProps> = ({ missions }) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
      {missions.map((mission) => (
        <button
          key={mission.id}
          type="button"
          onClick={() => toggleMission(mission.id)}
          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left active:scale-[0.99] transition-all ${
            mission.completed
              ? "bg-sky-500/10 dark:bg-sky-400/10 border-sky-500/45 dark:border-sky-400/40 text-slate-900 dark:text-slate-50"
              : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800/90 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                mission.completed
                  ? "bg-sky-600 border-sky-600 text-white"
                  : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
              }`}
            >
              {mission.completed ? (
                <Check className="w-3 h-3 stroke-[2.5]" />
              ) : null}
            </span>
            <span className="text-xs font-medium truncate">{mission.title}</span>
          </div>
          <span
            className={`font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              mission.completed
                ? "text-amber-600 dark:text-amber-400"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            +{mission.xp} XP
          </span>
        </button>
      ))}
    </div>
  );
};
