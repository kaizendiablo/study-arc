import type { SubjectId } from "../types";

export interface SubjectVisualTheme {
  accentHex: string;
  secondaryHex: string;
  textClass: string;
  strokeClass: string;
  barGradientClass: string;
  hoverBorderClass: string;
  glowClass: string;
  softBgClass: string;
  indicatorBgClass: string;
}

export const SUBJECT_VISUAL_THEMES: Record<SubjectId, SubjectVisualTheme> = {
  physics: {
    accentHex: "#38BDF8",
    secondaryHex: "#3B82F6",
    textClass: "text-sky-600 dark:text-sky-400",
    strokeClass: "stroke-sky-500 dark:stroke-sky-400",
    barGradientClass: "from-sky-500 to-blue-500",
    hoverBorderClass: "hover:border-sky-400/60 dark:hover:border-sky-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(56,189,248,0.45)]",
    softBgClass: "bg-sky-500/10 dark:bg-sky-400/10",
    indicatorBgClass: "bg-sky-500 dark:bg-sky-400",
  },
  chemistry: {
    accentHex: "#2DD4BF",
    secondaryHex: "#06B6D4",
    textClass: "text-teal-600 dark:text-teal-400",
    strokeClass: "stroke-teal-500 dark:stroke-teal-400",
    barGradientClass: "from-teal-500 to-cyan-400",
    hoverBorderClass: "hover:border-teal-400/60 dark:hover:border-teal-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(45,212,191,0.42)]",
    softBgClass: "bg-teal-500/10 dark:bg-teal-400/10",
    indicatorBgClass: "bg-teal-500 dark:bg-teal-400",
  },
  mathematics: {
    accentHex: "#8B5CF6",
    secondaryHex: "#6366F1",
    textClass: "text-violet-600 dark:text-violet-400",
    strokeClass: "stroke-violet-500 dark:stroke-violet-400",
    barGradientClass: "from-violet-500 to-indigo-400",
    hoverBorderClass: "hover:border-violet-400/60 dark:hover:border-violet-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(139,92,246,0.45)]",
    softBgClass: "bg-violet-500/10 dark:bg-violet-400/10",
    indicatorBgClass: "bg-violet-500 dark:bg-violet-400",
  },
  computer_science: {
    accentHex: "#34D399",
    secondaryHex: "#10B981",
    textClass: "text-emerald-600 dark:text-emerald-400",
    strokeClass: "stroke-emerald-500 dark:stroke-emerald-400",
    barGradientClass: "from-emerald-500 to-teal-400",
    hoverBorderClass: "hover:border-emerald-400/60 dark:hover:border-emerald-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(52,211,153,0.4)]",
    softBgClass: "bg-emerald-500/10 dark:bg-emerald-400/10",
    indicatorBgClass: "bg-emerald-500 dark:bg-emerald-400",
  },
  english: {
    accentHex: "#FBBF24",
    secondaryHex: "#D97706",
    textClass: "text-amber-600 dark:text-amber-400",
    strokeClass: "stroke-amber-500 dark:stroke-amber-400",
    barGradientClass: "from-amber-400 to-yellow-500",
    hoverBorderClass: "hover:border-amber-400/60 dark:hover:border-amber-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(251,191,36,0.38)]",
    softBgClass: "bg-amber-500/10 dark:bg-amber-400/10",
    indicatorBgClass: "bg-amber-500 dark:bg-amber-400",
  },
  physical_education: {
    accentHex: "#FB7185",
    secondaryHex: "#F43F5E",
    textClass: "text-rose-600 dark:text-rose-400",
    strokeClass: "stroke-rose-500 dark:stroke-rose-400",
    barGradientClass: "from-rose-500 to-pink-500",
    hoverBorderClass: "hover:border-rose-400/60 dark:hover:border-rose-400/45",
    glowClass: "dark:hover:shadow-[0_0_28px_-10px_rgba(251,113,133,0.4)]",
    softBgClass: "bg-rose-500/10 dark:bg-rose-400/10",
    indicatorBgClass: "bg-rose-500 dark:bg-rose-400",
  },
};

export function getSubjectVisualTheme(subjectId: SubjectId): SubjectVisualTheme {
  return SUBJECT_VISUAL_THEMES[subjectId] ?? SUBJECT_VISUAL_THEMES.physics;
}
