import React from "react";
import { AlertTriangle, Lock, Unlock } from "lucide-react";
import type { ChapterPrerequisiteEvaluation } from "../../academic/prerequisiteEngine";

interface PrerequisiteStatusProps {
  prereqEval: ChapterPrerequisiteEvaluation | undefined;
  onOpenDiagnostic: () => void;
}

export const PrerequisiteStatus: React.FC<PrerequisiteStatusProps> = ({
  prereqEval,
  onOpenDiagnostic,
}) => {
  if (
    !prereqEval ||
    (!prereqEval.isLocked &&
      !prereqEval.overridden &&
      !prereqEval.hasUnverifiedDependencies)
  ) {
    return null;
  }

  return (
    <div
      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
        prereqEval.isLocked
          ? "bg-amber-500/8 border-amber-500/35 text-amber-800 dark:text-amber-200"
          : prereqEval.overridden
            ? "bg-violet-500/8 border-violet-500/30 text-violet-800 dark:text-violet-200"
            : "bg-slate-50 dark:bg-[#080D1B] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
      }`}
    >
      <div className="flex items-start gap-2 min-w-0">
        {prereqEval.isLocked ? (
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
        ) : prereqEval.overridden ? (
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-violet-500" />
        ) : (
          <Unlock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
        )}
        <div className="space-y-0.5 min-w-0">
          {prereqEval.isLocked ? (
            <>
              <div className="font-semibold">
                Prerequisite Locked ({prereqEval.missingRequirements.length}{" "}
                missing)
              </div>
              <div className="text-[11px] opacity-90">
                Requires:{" "}
                {prereqEval.missingRequirements
                  .map(
                    (m) =>
                      `${m.prerequisiteChapter?.title ?? "Prerequisite"} (${m.dependency.requiredConcept})`
                  )
                  .join(" · ")}
              </div>
            </>
          ) : prereqEval.overridden ? (
            <div>
              Manual Override Active — prerequisite remains unmastered.
              Diagnostic test still available.
            </div>
          ) : (
            <div>
              Suggested prerequisite linked (unverified placeholder — auto-lock
              disabled).
            </div>
          )}
        </div>
      </div>

      {prereqEval.hasDependencies ? (
        <button
          type="button"
          onClick={onOpenDiagnostic}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <span>
            {prereqEval.isLocked
              ? "Diagnostic / Override"
              : "Prerequisite Details"}
          </span>
        </button>
      ) : null}
    </div>
  );
};
