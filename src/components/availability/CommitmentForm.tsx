import React, { useState } from "react";
import { Plus } from "lucide-react";
import { nextAvailabilityId } from "../../planner/availabilityEngine";
import type {
  CommitmentCategory,
  CommitmentFlexibility,
  CommitmentItem,
} from "../../types";
import {
  CATEGORIES,
  computeDurationBetween,
  type AvailabilityNotice,
} from "./shared";

interface CommitmentFormProps {
  onAdd: (item: CommitmentItem) => void;
  onNotice: (notice: AvailabilityNotice) => void;
}

export const CommitmentForm: React.FC<CommitmentFormProps> = ({
  onAdd,
  onNotice,
}) => {
  const [newLabel, setNewLabel] = useState("");
  const [newCategory, setNewCategory] = useState<CommitmentCategory>("shop");
  const [newFlexibility, setNewFlexibility] =
    useState<CommitmentFlexibility>("fixed");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newDuration, setNewDuration] = useState("60");

  const handleAddCommitment = () => {
    const label = newLabel.trim();
    if (!label) {
      onNotice({ type: "warning", text: "Enter a commitment label." });
      return;
    }
    const rangeDur = computeDurationBetween(newStart, newEnd);
    const manualDur = Number(newDuration);
    const durationMinutes =
      rangeDur ??
      (Number.isFinite(manualDur) && manualDur > 0
        ? Math.round(manualDur)
        : null);

    onAdd({
      id: nextAvailabilityId("cmt"),
      label,
      category: newCategory,
      flexibility: newFlexibility,
      startTime: newStart || null,
      endTime: newEnd || null,
      durationMinutes,
      ambiguous: false,
      source: "override",
    });

    setNewLabel("");
    setNewStart("");
    setNewEnd("");
    setNewDuration("60");
  };

  return (
    <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-[#080D1B]/60 border border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
      <div className="sm:col-span-3">
        <label className="block text-[11px] text-slate-500 mb-1">
          Add Commitment
        </label>
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder="e.g., Shop counter duty"
          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div className="sm:col-span-2">
        <label className="block text-[11px] text-slate-500 mb-1">
          Category
        </label>
        <select
          value={newCategory}
          onChange={(e) =>
            setNewCategory(e.target.value as CommitmentCategory)
          }
          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="block text-[11px] text-slate-500 mb-1">Type</label>
        <select
          value={newFlexibility}
          onChange={(e) =>
            setNewFlexibility(e.target.value as CommitmentFlexibility)
          }
          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          <option value="fixed">Fixed</option>
          <option value="flexible">Flexible</option>
        </select>
      </div>
      <div className="sm:col-span-1">
        <label className="block text-[11px] text-slate-500 mb-1">Start</label>
        <input
          type="time"
          value={newStart}
          onChange={(e) => setNewStart(e.target.value)}
          className="w-full px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div className="sm:col-span-1">
        <label className="block text-[11px] text-slate-500 mb-1">End</label>
        <input
          type="time"
          value={newEnd}
          onChange={(e) => setNewEnd(e.target.value)}
          className="w-full px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div className="sm:col-span-1">
        <label className="block text-[11px] text-slate-500 mb-1">Mins</label>
        <input
          type="number"
          min={5}
          max={720}
          value={newDuration}
          onChange={(e) => setNewDuration(e.target.value)}
          className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
        />
      </div>
      <div className="sm:col-span-2">
        <button
          type="button"
          onClick={handleAddCommitment}
          className="w-full inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>
    </div>
  );
};
