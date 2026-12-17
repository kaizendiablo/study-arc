import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Pause, Play, RotateCcw } from "lucide-react";
import { getSubjectById } from "../data/curriculum";
import type {
  ChapterRecord,
  StudySessionLog,
  SubjectId,
  SubjectRecord,
} from "../types";
import { ArcGauge } from "./ArcGauge";

interface FocusTimerViewProps {
  subjects: SubjectRecord[];
  chapters: ChapterRecord[];
  initialChapter: ChapterRecord | null;
  sessions: StudySessionLog[];
  onLogSession: (payload: {
    subjectId: SubjectId;
    chapterId: string;
    chapterTitle: string;
    minutes: number;
    notes: string;
  }) => Promise<void> | void;
}

const PRESETS = [
  { id: "sprint", label: "15m Quick Revision", minutes: 15 },
  { id: "pomodoro", label: "25m Pomodoro", minutes: 25 },
  { id: "deep", label: "50m Deep Block", minutes: 50 },
] as const;

export const FocusTimerView: React.FC<FocusTimerViewProps> = ({
  subjects,
  chapters,
  initialChapter,
  sessions,
  onLogSession,
}) => {
  const fallbackChapter = initialChapter ?? chapters[0];
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>(
    fallbackChapter?.subjectId ?? "physics"
  );
  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    fallbackChapter?.id ?? ""
  );
  const [presetMinutes, setPresetMinutes] = useState<number>(25);
  const [secondsLeft, setSecondsLeft] = useState<number>(25 * 60);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [notes, setNotes] = useState<string>("");
  const notesRef = useRef<string>("");
  const [completionBanner, setCompletionBanner] = useState<string | null>(null);

  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);

  useEffect(() => {
    if (initialChapter) {
      setSelectedSubject(initialChapter.subjectId);
      setSelectedChapterId(initialChapter.id);
    }
  }, [initialChapter]);

  const subjectChapters = useMemo(
    () => chapters.filter((c) => c.subjectId === selectedSubject),
    [chapters, selectedSubject]
  );

  const activeChapter = useMemo(
    () =>
      subjectChapters.find((c) => c.id === selectedChapterId) ??
      subjectChapters[0] ??
      chapters[0],
    [subjectChapters, selectedChapterId, chapters]
  );

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning]);

  useEffect(() => {
    if (!isRunning || secondsLeft !== 0 || !activeChapter) return;
    setIsRunning(false);
    setSecondsLeft(presetMinutes * 60);
    const sessionNotes =
      notesRef.current.trim() || "Completed timed focus block.";
    void onLogSession({
      subjectId: activeChapter.subjectId,
      chapterId: activeChapter.id,
      chapterTitle: activeChapter.title,
      minutes: presetMinutes,
      notes: sessionNotes,
    });
    setCompletionBanner(
      `Logged ${presetMinutes}m focus session on ${activeChapter.title} (+${presetMinutes * 2} XP).`
    );
    setNotes("");
  }, [isRunning, secondsLeft, presetMinutes, activeChapter, onLogSession]);

  const handleSelectPreset = (minutes: number) => {
    setIsRunning(false);
    setPresetMinutes(minutes);
    setSecondsLeft(minutes * 60);
    setCompletionBanner(null);
  };

  const handleSubjectChange = (subjId: SubjectId) => {
    setSelectedSubject(subjId);
    const first = chapters.find((c) => c.subjectId === subjId);
    if (first) setSelectedChapterId(first.id);
  };

  const handleCompleteNow = () => {
    if (!activeChapter) return;
    const elapsedSeconds = presetMinutes * 60 - secondsLeft;
    const loggedMinutes =
      elapsedSeconds >= 60 ? Math.round(elapsedSeconds / 60) : presetMinutes;
    setIsRunning(false);
    setSecondsLeft(presetMinutes * 60);
    void onLogSession({
      subjectId: activeChapter.subjectId,
      chapterId: activeChapter.id,
      chapterTitle: activeChapter.title,
      minutes: loggedMinutes,
      notes: notes.trim() || "Logged focus study session.",
    });
    setCompletionBanner(
      `Logged ${loggedMinutes}m focus session on ${activeChapter.title} (+${loggedMinutes * 2} XP).`
    );
    setNotes("");
  };

  const totalSeconds = presetMinutes * 60;
  const elapsedPct = Math.round(((totalSeconds - secondsLeft) / totalSeconds) * 100);
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");
  const activeSubjectDef = getSubjectById(
    activeChapter?.subjectId ?? selectedSubject,
    subjects
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Timer Stage */}
      <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Deep Study Timer
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Earn 2 XP per minute saved to IndexedDB
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400">
            +{presetMinutes * 2} XP
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelectPreset(p.minutes)}
              className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                presetMinutes === p.minutes
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col items-center py-4">
          <ArcGauge
            percent={elapsedPct}
            size={188}
            strokeWidth={11}
            strokeClass={activeSubjectDef.accentStrokeClass}
            label={`${mins}:${secs}`}
            sublabel={isRunning ? "In Focus" : "Ready"}
          />
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Subject
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => handleSubjectChange(e.target.value as SubjectId)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
            >
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Target Chapter
            </label>
            <select
              value={activeChapter?.id ?? ""}
              onChange={(e) => setSelectedChapterId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
            >
              {subjectChapters.length === 0 ? (
                <option value="">No chapters in subject yet</option>
              ) : (
                subjectChapters.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Session Goal or Revision Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Concept notes and practice problems"
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            disabled={!activeChapter}
            onClick={() => {
              setCompletionBanner(null);
              setIsRunning((r) => !r);
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
          >
            {isRunning ? (
              <>
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4" />
                <span>Start Timer</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsRunning(false);
              setSecondsLeft(presetMinutes * 60);
            }}
            aria-label="Reset timer"
            className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            disabled={!activeChapter}
            onClick={handleCompleteNow}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>Log Session</span>
          </button>
        </div>

        {completionBanner ? (
          <div className="p-3 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 text-xs text-teal-800 dark:text-teal-200">
            {completionBanner}
          </div>
        ) : null}
      </section>

      {/* Study Session Log Table */}
      <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Focus Session Log
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Recorded deep work blocks stored in IndexedDB
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
            {sessions.reduce((sum, s) => sum + s.minutes, 0)} total mins
          </span>
        </div>

        {sessions.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No focus sessions recorded yet. Start the timer or click Log Session after completing a study block.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Subject & Chapter</th>
                  <th className="py-2.5 pr-4 font-medium">Notes</th>
                  <th className="py-2.5 pr-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 font-medium text-right">XP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {sessions.map((session) => {
                  const subj = getSubjectById(session.subjectId, subjects);
                  return (
                    <tr
                      key={session.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pr-4 align-top">
                        <div className={`text-xs font-semibold ${subj.accentTextClass}`}>
                          {subj.shortName}
                        </div>
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                          {session.chapterTitle}
                        </div>
                        {session.chapterReferenceStatus === "unavailable" ||
                        session.chapterId === "unavailable" ? (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Unavailable chapter · Historical record
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 align-top text-xs text-slate-600 dark:text-slate-400 max-w-xs">
                        {session.notes}
                      </td>
                      <td className="py-3 pr-4 align-top text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {session.minutes}m
                      </td>
                      <td className="py-3 align-top text-right font-mono tabular-nums text-xs font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                        +{session.xpEarned}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
