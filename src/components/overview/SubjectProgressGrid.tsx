import React from "react";
import { ArrowRight } from "lucide-react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import { ACADEMIC_YEAR } from "../../data/curriculum";
import type {
  CurriculumMetaRecord,
  SubjectId,
  SubjectRecord,
} from "../../types";
import type { getSubjectProgressStats } from "../../utils/gamification";
import type { getSubjectVisualTheme } from "../../utils/subjectTheme";
import { ArcGauge } from "../ArcGauge";

export interface SubjectOverviewEntry {
  subject: SubjectRecord;
  stats: ReturnType<typeof getSubjectProgressStats>;
  theme: ReturnType<typeof getSubjectVisualTheme>;
}

interface SubjectProgressGridProps {
  curriculumMeta?: CurriculumMetaRecord;
  placeholderCount: number;
  subjectOverview: SubjectOverviewEntry[];
  subjectSummaryMap: Map<
    SubjectId,
    CentralAcademicSnapshot["subjectSummaries"][number]
  >;
  onSelectSubject: (subjectId: SubjectId) => void;
}

export const SubjectProgressGrid: React.FC<SubjectProgressGridProps> = ({
  curriculumMeta,
  placeholderCount,
  subjectOverview,
  subjectSummaryMap,
  onSelectSubject,
}) => {
  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Subject Mastery Arcs
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {curriculumMeta?.academicYear || ACADEMIC_YEAR} · Live IndexedDB
            mastery across all six subjects
            {placeholderCount > 0
              ? ` (${placeholderCount} placeholder ${placeholderCount === 1 ? "slot" : "slots"})`
              : ""}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        {subjectOverview.map(({ subject, stats, theme }) => (
          <button
            key={subject.id}
            type="button"
            onClick={() => onSelectSubject(subject.id)}
            className={`group text-left bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${theme.hoverBorderClass} ${theme.glowClass}`}
          >
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Code {subject.code} · {subject.theoryMarks}+
                  {subject.practicalMarks} Marks
                </div>
                <div className="font-display text-base font-semibold text-slate-900 dark:text-slate-50 truncate">
                  {subject.name}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                  {stats.masteredChapters}/{stats.totalChapters} mastered ·{" "}
                  {stats.inProgressChapters} active ·{" "}
                  {subjectSummaryMap.get(subject.id)
                    ?.demonstratedMasteryPercent !== null &&
                  subjectSummaryMap.get(subject.id)
                    ?.demonstratedMasteryPercent !== undefined
                    ? `${subjectSummaryMap.get(subject.id)?.demonstratedMasteryPercent}% mastery`
                    : "No mastery data"}
                </div>

                {/* Animated subject accent progress bar */}
                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${theme.barGradientClass} transition-[width] duration-500 ease-out`}
                    style={{ width: `${stats.percent}%` }}
                  />
                </div>

                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-medium pt-0.5 ${theme.textClass}`}
                >
                  <span>Manage syllabus</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                </div>
              </div>

              <ArcGauge
                percent={stats.percent}
                size={94}
                strokeWidth={8}
                accentHex={theme.accentHex}
                secondaryHex={theme.secondaryHex}
                showTicks
              />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
};
