import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
} from "lucide-react";
import {
  deleteDailyAvailabilityOverride,
  saveDailyAvailability,
} from "../db/studyArcDb";
import {
  calculateAvailableStudyWindow,
  formatDurationLabel,
  nextAvailabilityId,
  parseNaturalLanguageAvailability,
  resolveEffectiveDailyAvailability,
} from "../planner/availabilityEngine";
import type {
  ClarificationPrompt,
  CommitmentCategory,
  CommitmentFlexibility,
  CommitmentItem,
  DailyAvailabilityRecord,
  DayScheduleType,
  WeeklyAvailabilityProfileRecord,
} from "../types";
import { AvailabilityPromptInput } from "./availability/AvailabilityPromptInput";
import { AvailabilitySummary } from "./availability/AvailabilitySummary";
import {
  ClarificationPanel,
  type ClarificationInputValue,
} from "./availability/ClarificationPanel";
import { CommitmentForm } from "./availability/CommitmentForm";
import { CommitmentList } from "./availability/CommitmentList";
import {
  computeDurationBetween,
  type AvailabilityNotice,
} from "./availability/shared";
import { TemporaryOverrideEditor } from "./availability/TemporaryOverrideEditor";
import { WeeklyAvailabilityEditor } from "./availability/WeeklyAvailabilityEditor";

interface AvailabilityManagerPanelProps {
  selectedDate: string;
  dailyAvailabilityRecords: DailyAvailabilityRecord[];
  weeklyProfile: WeeklyAvailabilityProfileRecord;
  onTriggerPlanWithAvailability: (params: {
    availability: DailyAvailabilityRecord;
    rescheduleMode: boolean;
    rescheduleTrigger?: string;
  }) => void;
}

export const AvailabilityManagerPanel: React.FC<
  AvailabilityManagerPanelProps
> = ({
  selectedDate,
  dailyAvailabilityRecords,
  weeklyProfile,
  onTriggerPlanWithAvailability,
}) => {
  const effectiveFromDb = useMemo(
    () =>
      resolveEffectiveDailyAvailability({
        dateIso: selectedDate,
        weeklyProfile,
        dailyRecords: dailyAvailabilityRecords,
      }),
    [selectedDate, weeklyProfile, dailyAvailabilityRecords]
  );

  const [draft, setDraft] = useState<DailyAvailabilityRecord>(effectiveFromDb);
  const [promptText, setPromptText] = useState(effectiveFromDb.rawPrompt ?? "");
  const [isExtracting, setIsExtracting] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [notice, setNotice] = useState<AvailabilityNotice | null>(null);
  const [rescheduleSignal, setRescheduleSignal] = useState<string>("none");

  useEffect(() => {
    setDraft(effectiveFromDb);
    setPromptText(effectiveFromDb.rawPrompt ?? "");
    setRescheduleSignal("none");
  }, [effectiveFromDb.date, effectiveFromDb.updatedAt, effectiveFromDb.isOverride]);

  const budgetSummary = useMemo(
    () => calculateAvailableStudyWindow(draft),
    [draft]
  );

  const openClarifications = draft.clarifications.filter((c) => !c.resolved);
  const clarResetKey = `${effectiveFromDb.date}|${effectiveFromDb.updatedAt}|${effectiveFromDb.isOverride}`;

  const applyParsedResult = (
    parsed: ReturnType<typeof parseNaturalLanguageAvailability>,
    rawInput: string,
    modeLabel: string,
    mergeWithExisting: boolean
  ) => {
    const cancelledSet = new Set(parsed.cancelledCategories);
    let baseCommitments = mergeWithExisting
      ? draft.commitments.map((c) =>
          cancelledSet.has(c.category) ? { ...c, cancelled: true } : c
        )
      : draft.commitments
          .filter((c) => c.source === "recurring")
          .map((c) =>
            cancelledSet.has(c.category) ? { ...c, cancelled: true } : c
          );

    // Avoid duplicating recurring school/coaching if the prompt explicitly supplies one of the same category
    const extractedCategories = new Set(
      parsed.commitments.map((c) => c.category)
    );
    if (!mergeWithExisting) {
      baseCommitments = baseCommitments.filter(
        (c) => !extractedCategories.has(c.category) || c.cancelled
      );
    }

    const updated: DailyAvailabilityRecord = {
      ...draft,
      dayType: parsed.dayTypeHint ?? draft.dayType,
      declaredStudyMinutes:
        parsed.declaredStudyMinutes ?? draft.declaredStudyMinutes,
      totalFreeMinutes: parsed.totalFreeMinutes ?? draft.totalFreeMinutes,
      sleepMinutes: parsed.sleepMinutes ?? draft.sleepMinutes,
      isOverride: true,
      rawPrompt: rawInput,
      unexpectedChangeNote:
        parsed.rescheduleSignal !== "none"
          ? rawInput
          : draft.unexpectedChangeNote,
      commitments: [...baseCommitments, ...parsed.commitments],
      clarifications: parsed.clarifications,
      updatedAt: new Date().toISOString(),
    };

    setDraft(updated);
    setRescheduleSignal(parsed.rescheduleSignal);

    const needsClar = parsed.clarifications.length;
    setNotice({
      type: needsClar > 0 ? "warning" : "success",
      text: `${modeLabel}: extracted ${parsed.commitments.length} commitment(s)${
        parsed.declaredStudyMinutes !== null
          ? `, study cap ${formatDurationLabel(parsed.declaredStudyMinutes)}`
          : ""
      }${
        parsed.cancelledCategories.length > 0
          ? `, cancelled ${parsed.cancelledCategories.join(", ")}`
          : ""
      }.${
        needsClar > 0
          ? ` Please clarify ${needsClar} ambiguous item(s) below.`
          : " Review and save or generate your schedule."
      }`,
    });
  };

  const handleExtractFromPrompt = async (
    overrideText?: string,
    mergeWithExisting = false
  ) => {
    const text = (overrideText ?? promptText).trim();
    if (!text) {
      setNotice({
        type: "warning",
        text: "Enter your day's availability or commitments first.",
      });
      return;
    }
    if (overrideText !== undefined) {
      setPromptText(text);
    }

    setIsExtracting(true);
    setNotice(null);

    try {
      // Try server AI parser first; fall back cleanly to offline parser when unavailable
      let usedAi = false;
      try {
        const res = await fetch("/api/ai/parse-availability", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            wakeTime: draft.wakeTime,
            dateIso: selectedDate,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            declaredStudyMinutes?: number | null;
            totalFreeMinutes?: number | null;
            sleepMinutes?: number | null;
            dayTypeHint?: DayScheduleType | null;
            commitments?: Array<{
              label: string;
              category: CommitmentCategory;
              flexibility: CommitmentFlexibility;
              startTime?: string | null;
              endTime?: string | null;
              durationMinutes?: number | null;
              ambiguous?: boolean;
              ambiguityReason?: string | null;
            }>;
            cancelledCategories?: CommitmentCategory[];
            clarifications?: Array<{
              field: ClarificationPrompt["field"];
              question: string;
              commitmentLabel?: string | null;
            }>;
            rescheduleSignal?: ReturnType<
              typeof parseNaturalLanguageAvailability
            >["rescheduleSignal"];
            summaryNotes?: string[];
          };

          if (Array.isArray(data.commitments)) {
            const mappedCommitments: CommitmentItem[] = data.commitments.map(
              (c) => ({
                id: nextAvailabilityId("cmt"),
                label: c.label,
                category: c.category,
                flexibility: c.flexibility,
                startTime: c.startTime ?? null,
                endTime: c.endTime ?? null,
                durationMinutes:
                  c.durationMinutes ??
                  computeDurationBetween(c.startTime, c.endTime),
                ambiguous: Boolean(c.ambiguous),
                ambiguityReason: c.ambiguityReason ?? undefined,
                source: "natural_language",
              })
            );

            const mappedClarifications: ClarificationPrompt[] = (
              data.clarifications ?? []
            ).map((cl) => {
              const matched = cl.commitmentLabel
                ? mappedCommitments.find(
                    (mc) =>
                      mc.label.toLowerCase() ===
                      cl.commitmentLabel!.toLowerCase()
                  )
                : undefined;
              return {
                id: nextAvailabilityId("clar"),
                commitmentId: matched?.id,
                field: cl.field,
                question: cl.question,
              };
            });

            applyParsedResult(
              {
                declaredStudyMinutes: data.declaredStudyMinutes ?? null,
                totalFreeMinutes: data.totalFreeMinutes ?? null,
                sleepMinutes: data.sleepMinutes ?? null,
                dayTypeHint: data.dayTypeHint ?? null,
                commitments: mappedCommitments,
                cancelledCategories: data.cancelledCategories ?? [],
                clarifications: mappedClarifications,
                rescheduleSignal: data.rescheduleSignal ?? "none",
                summaryNotes: data.summaryNotes ?? [],
              },
              text,
              "AI parser",
              mergeWithExisting
            );
            usedAi = true;
          }
        }
      } catch {
        // Offline or network failure — fall through transparently
      }

      if (!usedAi) {
        const parsed = parseNaturalLanguageAvailability(text, {
          wakeTime: draft.wakeTime,
        });
        applyParsedResult(parsed, text, "Offline parser", mergeWithExisting);
      }
    } finally {
      setIsExtracting(false);
    }
  };

  const handleResolveClarification = (
    clar: ClarificationPrompt,
    input: ClarificationInputValue
  ) => {
    if (clar.field === "studyBudget") {
      const mins = Math.max(0, Math.min(480, Number(input.durationMinutes) || 0));
      if (mins <= 0) {
        setNotice({
          type: "warning",
          text: "Enter realistic study minutes to resolve the clarification.",
        });
        return;
      }
      setDraft((prev) => ({
        ...prev,
        declaredStudyMinutes: mins,
        isOverride: true,
        clarifications: prev.clarifications.map((c) =>
          c.id === clar.id ? { ...c, resolved: true } : c
        ),
      }));
      return;
    }

    if (clar.commitmentId) {
      const parsedDur = Number(input.durationMinutes);
      const hasRange = Boolean(input.startTime && input.endTime);
      const rangeDur = hasRange
        ? computeDurationBetween(input.startTime, input.endTime)
        : null;

      setDraft((prev) => ({
        ...prev,
        isOverride: true,
        commitments: prev.commitments.map((c) => {
          if (c.id !== clar.commitmentId) return c;
          const nextStart = input.startTime || c.startTime || null;
          const nextEnd = input.endTime || c.endTime || null;
          const nextDur =
            rangeDur ??
            (Number.isFinite(parsedDur) && parsedDur > 0
              ? Math.round(parsedDur)
              : computeDurationBetween(nextStart, nextEnd) ??
                c.durationMinutes);
          return {
            ...c,
            startTime: nextStart,
            endTime: nextEnd,
            durationMinutes: nextDur,
            ambiguous: false,
            ambiguityReason: undefined,
          };
        }),
        clarifications: prev.clarifications.map((c) =>
          c.id === clar.id ? { ...c, resolved: true } : c
        ),
      }));
      setNotice({
        type: "success",
        text: "Clarification applied to commitment.",
      });
    } else {
      setDraft((prev) => ({
        ...prev,
        clarifications: prev.clarifications.map((c) =>
          c.id === clar.id ? { ...c, resolved: true } : c
        ),
      }));
    }
  };

  const handleAddCommitment = (item: CommitmentItem) => {
    setDraft((prev) => ({
      ...prev,
      isOverride: true,
      commitments: [...prev.commitments, item],
    }));
  };

  const handleUpdateCommitment = (
    id: string,
    patch: Partial<CommitmentItem>
  ) => {
    setDraft((prev) => ({
      ...prev,
      isOverride: true,
      commitments: prev.commitments.map((c) => {
        if (c.id !== id) return c;
        const merged = { ...c, ...patch };
        if (patch.startTime !== undefined || patch.endTime !== undefined) {
          const d = computeDurationBetween(merged.startTime, merged.endTime);
          if (d !== null) merged.durationMinutes = d;
        }
        return merged;
      }),
    }));
  };

  const handleDeleteCommitment = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      isOverride: true,
      commitments: prev.commitments.filter((c) => c.id !== id),
      clarifications: prev.clarifications.filter((c) => c.commitmentId !== id),
    }));
  };

  const handleUpdateDraft = (patch: Partial<DailyAvailabilityRecord>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveDaily = async (): Promise<DailyAvailabilityRecord> => {
    const saved = await saveDailyAvailability({
      ...draft,
      date: selectedDate,
      rawPrompt: promptText.trim() || undefined,
      isOverride: true,
    });
    setDraft(saved);
    setNotice({
      type: "success",
      text: `Saved availability override for ${selectedDate}. Your recurring weekly profile remains unchanged.`,
    });
    return saved;
  };

  const handleRevertOverride = async () => {
    await deleteDailyAvailabilityOverride(selectedDate);
    const reverted = resolveEffectiveDailyAvailability({
      dateIso: selectedDate,
      weeklyProfile,
      dailyRecords: dailyAvailabilityRecords.filter(
        (r) => r.date !== selectedDate
      ),
    });
    setDraft(reverted);
    setPromptText("");
    setNotice({
      type: "info",
      text: `Reverted ${selectedDate} back to your recurring weekly template.`,
    });
  };

  const planClickLockRef = useRef(false);
  const handlePlanClick = async (rescheduleMode: boolean) => {
    if (planClickLockRef.current) return;
    planClickLockRef.current = true;
    try {
      const saved = await handleSaveDaily();
      const updatedBudget =
        calculateAvailableStudyWindow(saved).effectiveStudyBudgetMinutes;
      setNotice({
        type: "info",
        text: rescheduleMode
          ? `Saved ${formatDurationLabel(updatedBudget)} availability for ${selectedDate}. Generating pending-task reschedule preview below for approval.`
          : `Saved ${formatDurationLabel(updatedBudget)} availability for ${selectedDate}. Generating adaptive plan preview below.`,
      });
      onTriggerPlanWithAvailability({
        availability: saved,
        rescheduleMode,
        rescheduleTrigger:
          rescheduleSignal !== "none"
            ? rescheduleSignal
            : rescheduleMode
              ? "manual_reschedule"
              : undefined,
      });
    } finally {
      planClickLockRef.current = false;
    }
  };

  return (
    <section className="bg-white/95 dark:bg-[#0D1426]/90 backdrop-blur-md border border-slate-200/90 dark:border-slate-800/90 rounded-2xl p-5 sm:p-6 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarClock className="w-4 h-4 text-sky-500" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-50">
              Availability & Commitments
            </h3>
            <span className="font-mono text-xs text-slate-500">
              {selectedDate}
            </span>
            {draft.isOverride ? (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/35">
                Temporary Override
              </span>
            ) : (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                Weekly Default
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tell Study Arc your real commitments today — fixed blocks and
            buffers are strictly protected when planning
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
          {draft.isOverride ? (
            <button
              type="button"
              onClick={() => void handleRevertOverride()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Revert to Weekly Default</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setPanelOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {panelOpen ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Configure</span>
              </>
            )}
          </button>
        </div>
      </div>

      <AvailabilitySummary budgetSummary={budgetSummary} notice={notice} />

      {panelOpen ? (
        <div className="space-y-5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          <AvailabilityPromptInput
            promptText={promptText}
            isExtracting={isExtracting}
            onPromptChange={setPromptText}
            onExtract={(overrideText, merge) =>
              void handleExtractFromPrompt(overrideText, merge)
            }
            onQuickChangeSignal={setRescheduleSignal}
          />

          <ClarificationPanel
            openClarifications={openClarifications}
            resetKey={clarResetKey}
            onResolve={handleResolveClarification}
          />

          <TemporaryOverrideEditor
            draft={draft}
            onUpdate={handleUpdateDraft}
          />

          <CommitmentList
            commitments={draft.commitments}
            onUpdate={handleUpdateCommitment}
            onDelete={handleDeleteCommitment}
          />

          <CommitmentForm onAdd={handleAddCommitment} onNotice={setNotice} />

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setWeeklyOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
            >
              {weeklyOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>Recurring Weekly Availability Profile</span>
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSaveDaily()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Availability</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePlanClick(false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-violet-600 hover:bg-violet-500 text-white"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generate Plan</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePlanClick(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reschedule Pending</span>
              </button>
            </div>
          </div>

          {weeklyOpen ? (
            <WeeklyAvailabilityEditor
              weeklyProfile={weeklyProfile}
              selectedDate={selectedDate}
              onNotice={setNotice}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
