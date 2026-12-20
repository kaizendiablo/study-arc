import React from "react";
import type { DailyAvailabilityRecord, DayScheduleType } from "../../types";
import { DAY_TYPES } from "./shared";

interface TemporaryOverrideEditorProps {
  draft: DailyAvailabilityRecord;
  onUpdate: (patch: Partial<DailyAvailabilityRecord>) => void;
}

export const TemporaryOverrideEditor: React.FC<TemporaryOverrideEditorProps> = ({
  draft,
  onUpdate,
}) => {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">Day Type</label>
        <select
          value={draft.dayType}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              dayType: e.target.value as DayScheduleType,
            })
          }
          className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {DAY_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Total Free (m)
        </label>
        <input
          type="number"
          min={0}
          max={960}
          step={15}
          value={draft.totalFreeMinutes ?? ""}
          placeholder="Auto"
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              totalFreeMinutes:
                e.target.value === ""
                  ? null
                  : Math.max(0, Math.min(960, Number(e.target.value))),
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Study Cap (m)
        </label>
        <input
          type="number"
          min={0}
          max={480}
          step={15}
          value={draft.declaredStudyMinutes}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              declaredStudyMinutes: Math.max(
                0,
                Math.min(480, Number(e.target.value) || 0)
              ),
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Sleep / Rest (m)
        </label>
        <input
          type="number"
          min={240}
          max={720}
          step={30}
          value={draft.sleepMinutes}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              sleepMinutes: Math.max(
                240,
                Math.min(720, Number(e.target.value) || 480)
              ),
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Buffer (m)
        </label>
        <input
          type="number"
          min={0}
          max={60}
          step={5}
          value={draft.bufferMinutes}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              bufferMinutes: Math.max(
                0,
                Math.min(60, Number(e.target.value) || 0)
              ),
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Wake Time
        </label>
        <input
          type="time"
          value={draft.wakeTime}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              wakeTime: e.target.value || "06:30",
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div>
        <label className="block text-[11px] text-slate-500 mb-1">
          Sleep Time
        </label>
        <input
          type="time"
          value={draft.sleepTime}
          onChange={(e) =>
            onUpdate({
              isOverride: true,
              sleepTime: e.target.value || "22:30",
            })
          }
          className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
    </div>
  );
};
