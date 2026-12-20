import React from "react";
import { Sparkles } from "lucide-react";
import { EXAMPLE_PLACEHOLDER, QUICK_CHANGES } from "./shared";

interface AvailabilityPromptInputProps {
  promptText: string;
  isExtracting: boolean;
  onPromptChange: (value: string) => void;
  onExtract: (overrideText?: string, mergeWithExisting?: boolean) => void;
  onQuickChangeSignal: (trigger: string) => void;
}

export const AvailabilityPromptInput: React.FC<AvailabilityPromptInputProps> = ({
  promptText,
  isExtracting,
  onPromptChange,
  onExtract,
  onQuickChangeSignal,
}) => {
  return (
    <div className="space-y-2.5">
      <label
        htmlFor="availability-nl-input"
        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
      >
        Describe your day in natural language
      </label>
      <textarea
        id="availability-nl-input"
        rows={2}
        value={promptText}
        onChange={(e) => onPromptChange(e.target.value)}
        placeholder={EXAMPLE_PLACEHOLDER}
        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_CHANGES.map((qc) => (
            <button
              key={qc.label}
              type="button"
              onClick={() => {
                onQuickChangeSignal(qc.trigger);
                onExtract(qc.prompt, true);
              }}
              className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {qc.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={isExtracting}
          onClick={() => onExtract(undefined, false)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>{isExtracting ? "Extracting..." : "Extract Commitments"}</span>
        </button>
      </div>
    </div>
  );
};
