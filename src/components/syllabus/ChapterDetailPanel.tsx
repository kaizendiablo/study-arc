import React, { useState } from "react";
import { Edit3, Lock, Play, Sparkles, Trash2 } from "lucide-react";
import type { CentralAcademicSnapshot } from "../../academic/academicEngine";
import { deleteChapter, updateChapter } from "../../db/studyArcDb";
import type {
  ChapterRecord,
  ChapterStatus,
  MissionRecord,
  SubjectRecord,
} from "../../types";
import { getSubjectVisualTheme } from "../../utils/subjectTheme";
import { ChapterStatusControl } from "./ChapterStatusControl";
import { MissionList } from "./MissionList";
import { PrerequisiteStatus } from "./PrerequisiteStatus";
import {
  STATUS_OPTIONS,
  renderAdaptiveBadgeClass,
  renderStatusIndicator,
} from "./shared";

interface ChapterDetailPanelProps {
  chapter: ChapterRecord;
  subject: SubjectRecord;
  missions: MissionRecord[];
  masteryEv: ReturnType<CentralAcademicSnapshot["masteryMap"]["get"]>;
  prereqEval: ReturnType<CentralAcademicSnapshot["prerequisiteMap"]["get"]>;
  smartRec: ReturnType<CentralAcademicSnapshot["recommendationMap"]["get"]>;
  onStartFocusOnChapter: (chapter: ChapterRecord) => void;
  onPracticeChapter: (chapter: ChapterRecord, topic?: string) => void;
  onOpenDiagnostic: (chapterId: string) => void;
}

export const ChapterDetailPanel: React.FC<ChapterDetailPanelProps> = ({
  chapter,
  subject,
  missions,
  masteryEv,
  prereqEval,
  smartRec,
  onStartFocusOnChapter,
  onPracticeChapter,
  onOpenDiagnostic,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editUnit, setEditUnit] = useState("");
  const [editStatus, setEditStatus] = useState<ChapterStatus>("Not Started");
  const [editPercent, setEditPercent] = useState<number>(0);
  const [editNotes, setEditNotes] = useState("");

  const theme = getSubjectVisualTheme(chapter.subjectId);
  const statusMeta = renderStatusIndicator(chapter.status);
  const StatusIcon = statusMeta.icon;

  const startEditing = () => {
    setEditTitle(chapter.title);
    setEditUnit(chapter.unit);
    setEditStatus(chapter.status);
    setEditPercent(chapter.progressPercent);
    setEditNotes(chapter.notes);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!editTitle.trim()) return;
    await updateChapter(chapter.id, {
      title: editTitle.trim(),
      unit: editUnit.trim() || "Unit 01",
      progressPercent: editPercent,
      notes: editNotes,
      isPlaceholder: false,
    });
    setIsEditing(false);
  };

  return (
    <article className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-sm border border-slate-200/90 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-5 space-y-4 transition-colors">
      {isEditing ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Chapter Title
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Unit Label
              </label>
              <input
                type="text"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Status
              </label>
              <select
                value={editStatus}
                onChange={(e) => {
                  const st = e.target.value as ChapterStatus;
                  setEditStatus(st);
                  if (st === "Not Started") setEditPercent(0);
                  else if (st === "Learning") setEditPercent(33);
                  else if (st === "Practised") setEditPercent(67);
                  else setEditPercent(100);
                }}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5 font-mono tabular-nums">
                Completion: {editPercent}%
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={editPercent}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setEditPercent(val);
                  if (val === 0) setEditStatus("Not Started");
                  else if (val < 50) setEditStatus("Learning");
                  else if (val < 100) setEditStatus("Practised");
                  else setEditStatus("Mastered");
                }}
                className="w-full accent-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                Notes
              </label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSaveEdit()}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white active:scale-[0.98] transition-all"
            >
              Save Changes
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className={`font-semibold ${theme.textClass}`}>
                  {subject.name} ({subject.code})
                </span>
                <span aria-hidden="true">·</span>
                <span>{chapter.unit}</span>
                <span aria-hidden="true">·</span>
                <span>{chapter.academicYear}</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${statusMeta.textClass}`}
                >
                  <StatusIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>{chapter.status}</span>
                </span>
                {chapter.archived ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500 dark:text-slate-400 font-medium">
                      Archived
                    </span>
                  </>
                ) : chapter.originType === "official_cbse" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Official CBSE
                      {chapter.sourcePageReference
                        ? ` (${chapter.sourcePageReference})`
                        : ""}
                    </span>
                  </>
                ) : chapter.originType === "user_added" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-600 dark:text-sky-400 font-medium">
                      User Added
                    </span>
                  </>
                ) : chapter.isPlaceholder ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                      Placeholder
                    </span>
                  </>
                ) : null}
              </div>
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50 flex flex-wrap items-center gap-2">
                <span>{chapter.title}</span>
                {masteryEv ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border ${renderAdaptiveBadgeClass(
                      masteryEv.adaptiveState
                    )}`}
                  >
                    {masteryEv.adaptiveState === "Locked" ? (
                      <Lock className="w-3 h-3" />
                    ) : null}
                    <span>{masteryEv.adaptiveState}</span>
                  </span>
                ) : null}
              </h3>
              {chapter.notes ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {chapter.notes}
                </p>
              ) : null}
              {masteryEv ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    Mastery:{" "}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {masteryEv.masteryScore !== null
                        ? `${masteryEv.masteryScore}% (${masteryEv.confidence})`
                        : "Not enough mastery data"}
                    </strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {chapter.weightageVerified
                      ? `Verified weightage: ${chapter.marksWeight}m`
                      : masteryEv.importanceLabel}
                  </span>
                  {masteryEv.uncorrectedMistakeCount > 0 ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-600 dark:text-rose-400">
                        {masteryEv.uncorrectedMistakeCount} open mistake
                        {masteryEv.uncorrectedMistakeCount === 1 ? "" : "s"}
                      </span>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <ChapterStatusControl
                chapterTitle={chapter.title}
                status={chapter.status}
                progressPercent={chapter.progressPercent}
                onStatusChange={(status) =>
                  void updateChapter(chapter.id, { status })
                }
                onPercentChange={(progressPercent) =>
                  void updateChapter(chapter.id, { progressPercent })
                }
              />

              <button
                type="button"
                onClick={() =>
                  onPracticeChapter(
                    chapter,
                    smartRec?.topicsRequiringAttention[0]
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-600/90 hover:bg-violet-500 text-white active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Practise</span>
              </button>

              <button
                type="button"
                onClick={() => onStartFocusOnChapter(chapter)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Focus</span>
              </button>

              <button
                type="button"
                onClick={startEditing}
                aria-label={`Edit ${chapter.title}`}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98] transition-all"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => deleteChapter(chapter.id)}
                aria-label={`Delete ${chapter.title}`}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 active:scale-[0.98] transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Animated Chapter Progress Bar */}
          <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full bg-gradient-to-r ${theme.barGradientClass} transition-[width] duration-500 ease-out`}
              style={{ width: `${chapter.progressPercent}%` }}
            />
          </div>

          <PrerequisiteStatus
            prereqEval={prereqEval}
            onOpenDiagnostic={() => onOpenDiagnostic(chapter.id)}
          />

          {smartRec ? (
            <div className="px-3 py-2 rounded-xl bg-slate-50/80 dark:bg-[#080D1B]/75 border border-slate-200/70 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span>
                <strong className="text-sky-700 dark:text-sky-400">
                  Next Action:
                </strong>{" "}
                {smartRec.nextActionLabel} ·{" "}
                {smartRec.recommendedQuestionCount} Qs (
                {smartRec.recommendedDifficulty} ·{" "}
                {smartRec.recommendedQuestionType})
              </span>
              {smartRec.topicsRequiringAttention.length > 0 ? (
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  Focus topics:{" "}
                  {smartRec.topicsRequiringAttention.slice(0, 2).join(", ")}
                </span>
              ) : null}
            </div>
          ) : null}

          <MissionList missions={missions} />
        </>
      )}
    </article>
  );
};
