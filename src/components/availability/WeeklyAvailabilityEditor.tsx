import React, { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { saveWeeklyAvailabilityProfile } from "../../db/studyArcDb";
import {
  formatTime12h,
  getDayOfWeekFromIso,
  nextAvailabilityId,
} from "../../planner/availabilityEngine";
import type {
  CommitmentCategory,
  CommitmentFlexibility,
  CommitmentItem,
  WeeklyAvailabilityProfileRecord,
  WeeklyDayTemplate,
} from "../../types";
import {
  CATEGORIES,
  computeDurationBetween,
  type AvailabilityNotice,
} from "./shared";

interface WeeklyAvailabilityEditorProps {
  weeklyProfile: WeeklyAvailabilityProfileRecord;
  selectedDate: string;
  onNotice: (notice: AvailabilityNotice) => void;
}

export const WeeklyAvailabilityEditor: React.FC<
  WeeklyAvailabilityEditorProps
> = ({ weeklyProfile, selectedDate, onNotice }) => {
  const [weeklyDraft, setWeeklyDraft] =
    useState<WeeklyAvailabilityProfileRecord>(weeklyProfile);
  const [activeWeeklyDay, setActiveWeeklyDay] = useState<
    0 | 1 | 2 | 3 | 4 | 5 | 6
  >(() => getDayOfWeekFromIso(selectedDate));
  const [weeklyCmtLabel, setWeeklyCmtLabel] = useState("");
  const [weeklyCmtCat, setWeeklyCmtCat] =
    useState<CommitmentCategory>("school");
  const [weeklyCmtFlex, setWeeklyCmtFlex] =
    useState<CommitmentFlexibility>("fixed");
  const [weeklyCmtStart, setWeeklyCmtStart] = useState("08:00");
  const [weeklyCmtEnd, setWeeklyCmtEnd] = useState("14:00");

  useEffect(() => {
    setWeeklyDraft(weeklyProfile);
  }, [weeklyProfile]);

  const currentWeeklyTemplate =
    weeklyDraft.days.find((d) => d.dayOfWeek === activeWeeklyDay) ??
    weeklyDraft.days[0];

  const updateWeeklyDay = (patch: Partial<WeeklyDayTemplate>) => {
    setWeeklyDraft((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.dayOfWeek === activeWeeklyDay ? { ...d, ...patch } : d
      ),
    }));
  };

  const handleAddWeeklyCommitment = () => {
    const label = weeklyCmtLabel.trim();
    if (!label) return;
    const dur = computeDurationBetween(weeklyCmtStart, weeklyCmtEnd);
    const item: CommitmentItem = {
      id: nextAvailabilityId("rec"),
      label,
      category: weeklyCmtCat,
      flexibility: weeklyCmtFlex,
      startTime: weeklyCmtStart || null,
      endTime: weeklyCmtEnd || null,
      durationMinutes: dur,
      source: "recurring",
    };
    updateWeeklyDay({
      commitments: [...currentWeeklyTemplate.commitments, item],
    });
    setWeeklyCmtLabel("");
  };

  const handleSaveWeeklyProfile = async () => {
    const saved = await saveWeeklyAvailabilityProfile(weeklyDraft);
    setWeeklyDraft(saved);
    onNotice({
      type: "success",
      text: "Saved recurring weekly availability profile. Temporary daily overrides stay intact.",
    });
  };

  return (
    <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Recurring Weekly Schedule
          </h4>
          <p className="text-[11px] text-slate-500">
            Changes apply as defaults for future days without deleting temporary
            overrides
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveWeeklyProfile()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white self-start sm:self-auto"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Weekly Profile</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {weeklyDraft.days.map((d) => (
          <button
            key={d.dayOfWeek}
            type="button"
            onClick={() => setActiveWeeklyDay(d.dayOfWeek)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
              d.dayOfWeek === activeWeeklyDay
                ? "bg-sky-600 border-sky-600 text-white"
                : "bg-white dark:bg-[#0D1426] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            }`}
          >
            {d.label.slice(0, 3)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Type</label>
          <select
            value={currentWeeklyTemplate.dayType}
            onChange={(e) =>
              updateWeeklyDay({
                dayType: e.target.value as WeeklyDayTemplate["dayType"],
              })
            }
            className="w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="school_day">School Day</option>
            <option value="coaching_day">Coaching Day</option>
            <option value="holiday">Holiday</option>
            <option value="weekend">Weekend</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">
            Free (m)
          </label>
          <input
            type="number"
            min={0}
            max={960}
            step={15}
            value={currentWeeklyTemplate.defaultFreeMinutes}
            onChange={(e) =>
              updateWeeklyDay({
                defaultFreeMinutes: Math.max(
                  0,
                  Math.min(960, Number(e.target.value) || 0)
                ),
              })
            }
            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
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
            value={currentWeeklyTemplate.defaultStudyMinutes}
            onChange={(e) =>
              updateWeeklyDay({
                defaultStudyMinutes: Math.max(
                  0,
                  Math.min(480, Number(e.target.value) || 0)
                ),
              })
            }
            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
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
            value={currentWeeklyTemplate.bufferMinutes}
            onChange={(e) =>
              updateWeeklyDay({
                bufferMinutes: Math.max(
                  0,
                  Math.min(60, Number(e.target.value) || 0)
                ),
              })
            }
            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Wake</label>
          <input
            type="time"
            value={currentWeeklyTemplate.wakeTime}
            onChange={(e) =>
              updateWeeklyDay({ wakeTime: e.target.value || "06:30" })
            }
            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Sleep</label>
          <input
            type="time"
            value={currentWeeklyTemplate.sleepTime}
            onChange={(e) =>
              updateWeeklyDay({ sleepTime: e.target.value || "22:30" })
            }
            className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        {currentWeeklyTemplate.commitments.map((c) => (
          <div
            key={c.id}
            className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1426] border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
          >
            <span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {c.label}
              </span>{" "}
              · <span className="capitalize">{c.flexibility}</span> ·{" "}
              <span className="font-mono text-slate-500">
                {c.startTime && c.endTime
                  ? `${formatTime12h(c.startTime)}–${formatTime12h(c.endTime)}`
                  : "untimed"}
              </span>
            </span>
            <button
              type="button"
              onClick={() =>
                updateWeeklyDay({
                  commitments: currentWeeklyTemplate.commitments.filter(
                    (x) => x.id !== c.id
                  ),
                })
              }
              aria-label={`Remove recurring ${c.label}`}
              className="p-1 text-slate-400 hover:text-rose-500"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
        <input
          type="text"
          value={weeklyCmtLabel}
          onChange={(e) => setWeeklyCmtLabel(e.target.value)}
          placeholder="Recurring commitment (e.g., Physics Tuition)"
          className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
        <select
          value={weeklyCmtCat}
          onChange={(e) =>
            setWeeklyCmtCat(e.target.value as CommitmentCategory)
          }
          className="sm:col-span-2 px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <select
          value={weeklyCmtFlex}
          onChange={(e) =>
            setWeeklyCmtFlex(e.target.value as CommitmentFlexibility)
          }
          className="sm:col-span-2 px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          <option value="fixed">Fixed</option>
          <option value="flexible">Flexible</option>
        </select>
        <input
          type="time"
          value={weeklyCmtStart}
          onChange={(e) => setWeeklyCmtStart(e.target.value)}
          className="sm:col-span-1 px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
        <input
          type="time"
          value={weeklyCmtEnd}
          onChange={(e) => setWeeklyCmtEnd(e.target.value)}
          className="sm:col-span-1 px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
        <button
          type="button"
          onClick={handleAddWeeklyCommitment}
          className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>
    </div>
  );
};
