import React, { useEffect, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import type { ClarificationPrompt } from "../../types";

export interface ClarificationInputValue {
  startTime: string;
  endTime: string;
  durationMinutes: string;
}

interface ClarificationPanelProps {
  openClarifications: ClarificationPrompt[];
  resetKey: string;
  onResolve: (clar: ClarificationPrompt, input: ClarificationInputValue) => void;
}

export const ClarificationPanel: React.FC<ClarificationPanelProps> = ({
  openClarifications,
  resetKey,
  onResolve,
}) => {
  const [clarInputs, setClarInputs] = useState<
    Record<string, ClarificationInputValue>
  >({});

  useEffect(() => {
    setClarInputs({});
  }, [resetKey]);

  if (openClarifications.length === 0) return null;

  return (
    <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/40 space-y-3">
      <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
        <AlertTriangle className="w-4 h-4" />
        <span>Quick Clarifications Needed ({openClarifications.length})</span>
      </div>
      <div className="space-y-2.5">
        {openClarifications.map((clar) => {
          const val = clarInputs[clar.id] ?? {
            startTime: "",
            endTime: "",
            durationMinutes: "",
          };
          return (
            <div
              key={clar.id}
              className="p-3 rounded-lg bg-white/80 dark:bg-[#080D1B]/90 border border-amber-500/25 space-y-2"
            >
              <p className="text-xs text-slate-800 dark:text-slate-200">
                {clar.question}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {clar.field !== "studyBudget" ? (
                  <>
                    <input
                      type="time"
                      aria-label="Start time"
                      value={val.startTime}
                      onChange={(e) =>
                        setClarInputs((prev) => ({
                          ...prev,
                          [clar.id]: {
                            ...val,
                            startTime: e.target.value,
                          },
                        }))
                      }
                      className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
                    />
                    <span className="text-[11px] text-slate-400">to</span>
                    <input
                      type="time"
                      aria-label="End time"
                      value={val.endTime}
                      onChange={(e) =>
                        setClarInputs((prev) => ({
                          ...prev,
                          [clar.id]: { ...val, endTime: e.target.value },
                        }))
                      }
                      className="px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
                    />
                  </>
                ) : null}
                <input
                  type="number"
                  min={10}
                  max={480}
                  step={5}
                  placeholder="Mins"
                  value={val.durationMinutes}
                  onChange={(e) =>
                    setClarInputs((prev) => ({
                      ...prev,
                      [clar.id]: {
                        ...val,
                        durationMinutes: e.target.value,
                      },
                    }))
                  }
                  className="w-20 px-2 py-1 text-xs font-mono bg-slate-50 dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
                />
                <button
                  type="button"
                  onClick={() => onResolve(clar, val)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-500 text-white"
                >
                  <Check className="w-3 h-3" />
                  <span>Apply</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
