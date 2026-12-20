import {
  CheckCircle2,
  CircleDashed,
  Compass,
  Crown,
} from "lucide-react";
import type { AdaptiveChapterState, ChapterStatus } from "../../types";

export const STATUS_OPTIONS: ChapterStatus[] = [
  "Not Started",
  "Learning",
  "Practised",
  "Mastered",
];

export function renderStatusIndicator(status: ChapterStatus) {
  switch (status) {
    case "Mastered":
      return {
        icon: Crown,
        textClass: "text-amber-600 dark:text-amber-400",
      };
    case "Practised":
      return {
        icon: CheckCircle2,
        textClass: "text-sky-600 dark:text-sky-400",
      };
    case "Learning":
      return {
        icon: Compass,
        textClass: "text-violet-600 dark:text-violet-400",
      };
    case "Not Started":
      return {
        icon: CircleDashed,
        textClass: "text-slate-500 dark:text-slate-400",
      };
  }
}

export function renderAdaptiveBadgeClass(state: AdaptiveChapterState): string {
  switch (state) {
    case "Locked":
      return "text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/30";
    case "Mastered":
      return "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30";
    case "Revision Due":
      return "text-rose-600 dark:text-rose-400 bg-rose-500/10 border-rose-500/30";
    case "Practising":
      return "text-sky-600 dark:text-sky-400 bg-sky-500/10 border-sky-500/30";
    case "Learning":
      return "text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/30";
    case "Available":
    default:
      return "text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-500/25";
  }
}
