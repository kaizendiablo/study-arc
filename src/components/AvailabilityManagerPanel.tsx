import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  deleteDailyAvailabilityOverride,
  saveDailyAvailability,
  saveWeeklyAvailabilityProfile,
} from "../db/studyArcDb";
import {
  calculateAvailableStudyWindow,
  formatDurationLabel,
  formatTime12h,
  getCommitmentDurationMinutes,
  getDayOfWeekFromIso,
  nextAvailabilityId,
  parseNaturalLanguageAvailability,
  resolveEffectiveDailyAvailability,
  timeToMinutes,
} from "../planner/availabilityEngine";
import type {
  ClarificationPrompt,
  CommitmentCategory,
  CommitmentFlexibility,
  CommitmentItem,
  DailyAvailabilityRecord,
  DayScheduleType,
  WeeklyAvailabilityProfileRecord,
  WeeklyDayTemplate,
} from "../types";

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

const CATEGORIES: Array<{ value: CommitmentCategory; label: string }> = [
  { value: "school", label: "School" },
  { value: "coaching", label: "Coaching / Tuition" },
  { value: "shop", label: "Shop / Business" },
  { value: "family", label: "Family" },
  { value: "personal_project", label: "Personal Project" },
  { value: "travel", label: "Travel" },
  { value: "sleep_rest", label: "Sleep / Rest" },
  { value: "other", label: "Other" },
];

const DAY_TYPES: Array<{ value: DayScheduleType; label: string }> = [
  { value: "school_day", label: "School Day" },
  { value: "coaching_day", label: "Coaching Day" },
  { value: "holiday", label: "Holiday" },
  { value: "weekend", label: "Weekend" },
  { value: "custom", label: "Custom Override" },
];

const QUICK_CHANGES: Array<{ label: string; prompt: string; trigger: string }> = [
  {
    label: "Unexpected shop work",
    prompt: "Unexpected shop work for 2 hours today",
    trigger: "unexpected_work",
  },
  {
    label: "Less free time",
    prompt: "I have less free time today and can study for 1 hour",
    trigger: "less_time",
  },
  {
    label: "Coaching cancelled",
    prompt: "Coaching cancelled today, so I have more free time",
    trigger: "cancelled_commitment",
  },
  {
    label: "Extra time today",
    prompt: "I have more free time today and can study for 4 hours",
    trigger: "more_time",
  },
];

const EXAMPLE_PLACEHOLDER =
  "I have school until 2 PM, need to help at the shop for two hours, have some personal work and can study for around three hours.";

function computeDurationBetween(
  startTime?: string | null,
  endTime?: string | null
): number | null {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s !== null && e !== null && e > s) return e - s;
  return null;
}

export const AvailabilityManagerPanel: React.FC<AvailabilityManagerPanelProps> = ({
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
  const [notice, setNotice] = useState<{
    type: "info" | "success" | "warning";
    text: string;
  } | null>(null);
  const [rescheduleSignal, setRescheduleSignal] = useState<string>("none");

  // New commitment form state
  const [newLabel, setNewLabel] = useState("");
  const [newCategory, setNewCategory] = useState<CommitmentCategory>("shop");
  const [newFlexibility, setNewFlexibility] =
    useState<CommitmentFlexibility>("fixed");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newDuration, setNewDuration] = useState("60");

  // Clarification inline edits keyed by clarification id
  const [clarInputs, setClarInputs] = useState<
    Record<string, { startTime: string; endTime: string; durationMinutes: string }>
  >({});

  // Weekly profile editor state
  const [weeklyDraft, setWeeklyDraft] =
    useState<WeeklyAvailabilityProfileRecord>(weeklyProfile);
  const [activeWeeklyDay, setActiveWeeklyDay] = useState<
    0 | 1 | 2 | 3 | 4 | 5 | 6
  >(() => getDayOfWeekFromIso(selectedDate));
  const [weeklyCmtLabel, setWeeklyCmtLabel] = useState("");
  const [weeklyCmtCat, setWeeklyCmtCat] = useState<CommitmentCategory>("school");
  const [weeklyCmtFlex, setWeeklyCmtFlex] =
    useState<CommitmentFlexibility>("fixed");
  const [weeklyCmtStart, setWeeklyCmtStart] = useState("08:00");
  const [weeklyCmtEnd, setWeeklyCmtEnd] = useState("14:00");

  useEffect(() => {
    setDraft(effectiveFromDb);
    setPromptText(effectiveFromDb.rawPrompt ?? "");
    setClarInputs({});
    setRescheduleSignal("none");
  }, [effectiveFromDb.date, effectiveFromDb.updatedAt, effectiveFromDb.isOverride]);

  useEffect(() => {
    setWeeklyDraft(weeklyProfile);
  }, [weeklyProfile]);

  const budgetSummary = useMemo(
    () => calculateAvailableStudyWindow(draft),
    [draft]
  );

  const fixedCommitments = draft.commitments.filter(
    (c) => c.flexibility === "fixed"
  );
  const flexibleCommitments = draft.commitments.filter(
    (c) => c.flexibility === "flexible"
  );
  const openClarifications = draft.clarifications.filter((c) => !c.resolved);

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
        parsed.rescheduleSignal !== "none" ? rawInput : draft.unexpectedChangeNote,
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

  const handleResolveClarification = (clar: ClarificationPrompt) => {
    const input = clarInputs[clar.id] ?? {
      startTime: "",
      endTime: "",
      durationMinutes: "",
    };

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
              : computeDurationBetween(nextStart, nextEnd) ?? c.durationMinutes);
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

  const handleAddCommitment = () => {
    const label = newLabel.trim();
    if (!label) {
      setNotice({ type: "warning", text: "Enter a commitment label." });
      return;
    }
    const rangeDur = computeDurationBetween(newStart, newEnd);
    const manualDur = Number(newDuration);
    const durationMinutes =
      rangeDur ??
      (Number.isFinite(manualDur) && manualDur > 0
        ? Math.round(manualDur)
        : null);

    const item: CommitmentItem = {
      id: nextAvailabilityId("cmt"),
      label,
      category: newCategory,
      flexibility: newFlexibility,
      startTime: newStart || null,
      endTime: newEnd || null,
      durationMinutes,
      ambiguous: false,
      source: "override",
    };

    setDraft((prev) => ({
      ...prev,
      isOverride: true,
      commitments: [...prev.commitments, item],
    }));
    setNewLabel("");
    setNewStart("");
    setNewEnd("");
    setNewDuration("60");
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
      const updatedBudget = calculateAvailableStudyWindow(saved).effectiveStudyBudgetMinutes;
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

  const currentWeeklyTemplate =
    weeklyDraft.days.find((d) => d.dayOfWeek === activeWeeklyDay) ??
    weeklyDraft.days[0];

  const updateWeeklyDay = (patch: Partial<WeeklyDayTemplate>) => {
    setWeeklyDraft((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.dayOfWeek === activeWeeklyDay ? { ...d, ...patch } : d
      ),
    }));
  };

  const handleAddWeeklyCommitment = () => {
    const label = weeklyCmtLabel.trim();
    if (!label) return;
    const dur = computeDurationBetween(weeklyCmtStart, weeklyCmtEnd);
    const item: CommitmentItem = {
      id: nextAvailabilityId("rec"),
      label,
      category: weeklyCmtCat,
      flexibility: weeklyCmtFlex,
      startTime: weeklyCmtStart || null,
      endTime: weeklyCmtEnd || null,
      durationMinutes: dur,
      source: "recurring",
    };
    updateWeeklyDay({
      commitments: [...currentWeeklyTemplate.commitments, item],
    });
    setWeeklyCmtLabel("");
  };

  const handleSaveWeeklyProfile = async () => {
    const saved = await saveWeeklyAvailabilityProfile(weeklyDraft);
    setWeeklyDraft(saved);
    setNotice({
      type: "success",
      text: "Saved recurring weekly availability profile. Temporary daily overrides stay intact.",
    });
  };

  const modeStyles =
    budgetSummary.availabilityMode === "low"
      ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35"
      : budgetSummary.availabilityMode === "high"
        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35"
        : "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35";

  const renderCommitmentRow = (item: CommitmentItem) => {
    const dur = getCommitmentDurationMinutes(item);
    return (
      <div
        key={item.id}
        className={`p-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          item.cancelled
            ? "bg-slate-100/70 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800/70 opacity-60"
            : item.ambiguous
              ? "bg-amber-500/8 border-amber-500/45"
              : "bg-slate-50/90 dark:bg-[#080D1B]/80 border-slate-200/80 dark:border-slate-800"
        }`}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={item.label}
              onChange={(e) =>
                handleUpdateCommitment(item.id, { label: e.target.value })
              }
              aria-label="Commitment label"
              className={`font-medium bg-transparent border-b border-transparent focus:border-sky-500 focus:outline-none text-slate-900 dark:text-slate-100 min-w-[140px] ${
                item.cancelled ? "line-through" : ""
              }`}
            />
            <span className="text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {item.category.replace("_", " ")}
            </span>
            {item.source === "recurring" ? (
              <span className="text-[10px] text-slate-500">recurring</span>
            ) : null}
            {item.ambiguous ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3 h-3" />
                Needs clarification
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="time"
              value={item.startTime ?? ""}
              onChange={(e) =>
                handleUpdateCommitment(item.id, {
                  startTime: e.target.value || null,
                  ambiguous: false,
                })
              }
              aria-label={`${item.label} start time`}
              className="px-2 py-0.5 font-mono text-[11px] bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
            />
            <span className="text-slate-400">to</span>
            <input
              type="time"
              value={item.endTime ?? ""}
              onChange={(e) =>
                handleUpdateCommitment(item.id, {
                  endTime: e.target.value || null,
                  ambiguous: false,
                })
              }
              aria-label={`${item.label} end time`}
              className="px-2 py-0.5 font-mono text-[11px] bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-700 rounded"
            />
            <span className="font-mono text-[11px] text-slate-500">
              {dur > 0 ? formatDurationLabel(dur) : "untimed"}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={() =>
              handleUpdateCommitment(item.id, {
                flexibility:
                  item.flexibility === "fixed" ? "flexible" : "fixed",
              })
            }
            className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
              item.flexibility === "fixed"
                ? "border-rose-500/35 text-rose-600 dark:text-rose-400 bg-rose-500/8"
                : "border-sky-500/35 text-sky-600 dark:text-sky-400 bg-sky-500/8"
            }`}
          >
            {item.flexibility === "fixed" ? "Fixed" : "Flexible"}
          </button>
          <button
            type="button"
            onClick={() =>
              handleUpdateCommitment(item.id, { cancelled: !item.cancelled })
            }
            className="px-2 py-1 rounded text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {item.cancelled ? "Restore" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={() => handleDeleteCommitment(item.id)}
            aria-label={`Remove ${item.label}`}
            className="p-1.5 rounded text-slate-400 hover:text-rose-500"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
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
            Tell Study Arc your real commitments today — fixed blocks and buffers are strictly protected when planning
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
          {draft.isOverride ? (
            <button
              type="button"
              onClick={handleRevertOverride}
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

      {/* Live Available Study-Time Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Declared Cap</div>
          <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            {formatDurationLabel(budgetSummary.declaredStudyMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Fixed Blocked</div>
          <div className="font-mono text-sm font-semibold text-rose-600 dark:text-rose-400 mt-0.5">
            {formatDurationLabel(budgetSummary.fixedMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Flexible</div>
          <div className="font-mono text-sm font-semibold text-sky-600 dark:text-sky-400 mt-0.5">
            {formatDurationLabel(budgetSummary.flexibleMinutes)}
          </div>
        </div>
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800">
          <div className="text-[11px] text-slate-500">Buffers</div>
          <div className="font-mono text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
            {budgetSummary.bufferMinutes}m
          </div>
        </div>
        <div className="p-3 rounded-xl bg-violet-500/8 border border-violet-500/35">
          <div className="text-[11px] text-violet-700 dark:text-violet-300">
            Net Usable Budget
          </div>
          <div className="font-mono text-sm font-bold text-violet-700 dark:text-violet-200 mt-0.5">
            {formatDurationLabel(budgetSummary.effectiveStudyBudgetMinutes)}
          </div>
        </div>
        <div className={`p-3 rounded-xl border ${modeStyles}`}>
          <div className="text-[11px] opacity-80">Strategy Mode</div>
          <div className="font-display text-sm font-semibold capitalize mt-0.5">
            {budgetSummary.availabilityMode}
            <span className="font-normal text-[11px] ml-1 opacity-80">
              {budgetSummary.availabilityMode === "low"
                ? "(triage)"
                : budgetSummary.availabilityMode === "high"
                  ? "(mock+)"
                  : "(balanced)"}
            </span>
          </div>
        </div>
      </div>

      {/* Free Clock Windows */}
      {budgetSummary.freeSlots.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1 font-medium text-slate-500">
            <Clock className="w-3.5 h-3.5" />
            Free windows:
          </span>
          {budgetSummary.freeSlots.map((slot) => (
            <span
              key={`${slot.startTime}-${slot.endTime}`}
              className="px-2 py-0.5 rounded-md font-mono text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25"
            >
              {formatTime12h(slot.startTime)}–{formatTime12h(slot.endTime)} (
              {formatDurationLabel(slot.durationMinutes)})
            </span>
          ))}
        </div>
      ) : null}

      {/* Conflict / Ambiguity Warnings */}
      {budgetSummary.conflictWarnings.length > 0 ? (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-800 dark:text-amber-200 space-y-1">
          {budgetSummary.conflictWarnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      ) : null}

      {notice ? (
        <div
          className={`p-3 rounded-xl text-xs border ${
            notice.type === "warning"
              ? "bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-200"
              : notice.type === "success"
                ? "bg-emerald-500/10 border-emerald-500/35 text-emerald-800 dark:text-emerald-200"
                : "bg-sky-500/10 border-sky-500/35 text-sky-800 dark:text-sky-200"
          }`}
        >
          {notice.text}
        </div>
      ) : null}

      {panelOpen ? (
        <div className="space-y-5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
          {/* Natural-Language Availability Prompt Box */}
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
              onChange={(e) => setPromptText(e.target.value)}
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
                      setRescheduleSignal(qc.trigger);
                      void handleExtractFromPrompt(qc.prompt, true);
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
                onClick={() => void handleExtractFromPrompt(undefined, false)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {isExtracting ? "Extracting..." : "Extract Commitments"}
                </span>
              </button>
            </div>
          </div>

          {/* Clarification Prompts Card */}
          {openClarifications.length > 0 ? (
            <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/40 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                <span>
                  Quick Clarifications Needed ({openClarifications.length})
                </span>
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
                            <span className="text-[11px] text-slate-400">
                              to
                            </span>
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
                          onClick={() => handleResolveClarification(clar)}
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
          ) : null}

          {/* Structured Daily Free Time & Study Budget Controls */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Day Type
              </label>
              <select
                value={draft.dayType}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    dayType: e.target.value as DayScheduleType,
                  }))
                }
                className="w-full px-2 py-1.5 text-xs bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              >
                {DAY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Total Free (m)
              </label>
              <input
                type="number"
                min={0}
                max={960}
                step={15}
                value={draft.totalFreeMinutes ?? ""}
                placeholder="Auto"
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    totalFreeMinutes:
                      e.target.value === ""
                        ? null
                        : Math.max(0, Math.min(960, Number(e.target.value))),
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Study Cap (m)
              </label>
              <input
                type="number"
                min={0}
                max={480}
                step={15}
                value={draft.declaredStudyMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    declaredStudyMinutes: Math.max(
                      0,
                      Math.min(480, Number(e.target.value) || 0)
                    ),
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Sleep / Rest (m)
              </label>
              <input
                type="number"
                min={240}
                max={720}
                step={30}
                value={draft.sleepMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    sleepMinutes: Math.max(
                      240,
                      Math.min(720, Number(e.target.value) || 480)
                    ),
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Buffer (m)
              </label>
              <input
                type="number"
                min={0}
                max={60}
                step={5}
                value={draft.bufferMinutes}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    bufferMinutes: Math.max(
                      0,
                      Math.min(60, Number(e.target.value) || 0)
                    ),
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Wake Time
              </label>
              <input
                type="time"
                value={draft.wakeTime}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    wakeTime: e.target.value || "06:30",
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                Sleep Time
              </label>
              <input
                type="time"
                value={draft.sleepTime}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    isOverride: true,
                    sleepTime: e.target.value || "22:30",
                  }))
                }
                className="w-full px-2 py-1.5 text-xs font-mono bg-slate-50 dark:bg-[#080D1B] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          {/* Fixed & Flexible Commitments Lists */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                Fixed Commitments ({fixedCommitments.length})
              </h4>
              {fixedCommitments.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No fixed commitments for this day.
                </p>
              ) : (
                <div className="space-y-2">
                  {fixedCommitments.map(renderCommitmentRow)}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-sky-600 dark:text-sky-400">
                Flexible Commitments ({flexibleCommitments.length})
              </h4>
              {flexibleCommitments.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No flexible commitments added.
                </p>
              ) : (
                <div className="space-y-2">
                  {flexibleCommitments.map(renderCommitmentRow)}
                </div>
              )}
            </div>
          </div>

          {/* Add Commitment Row */}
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
              <label className="block text-[11px] text-slate-500 mb-1">
                Type
              </label>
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
              <label className="block text-[11px] text-slate-500 mb-1">
                Start
              </label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] text-slate-500 mb-1">
                End
              </label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="w-full px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
            <div className="sm:col-span-1">
              <label className="block text-[11px] text-slate-500 mb-1">
                Mins
              </label>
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

          {/* Collapsible Recurring Weekly Availability Profile */}
          {weeklyOpen ? (
            <div className="p-4 rounded-xl bg-slate-50/90 dark:bg-[#080D1B]/80 border border-slate-200/80 dark:border-slate-800 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Recurring Weekly Schedule
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Changes apply as defaults for future days without deleting temporary overrides
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSaveWeeklyProfile()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-sky-600 hover:bg-sky-500 text-white self-start sm:self-auto"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Weekly Profile</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {weeklyDraft.days.map((d) => (
                  <button
                    key={d.dayOfWeek}
                    type="button"
                    onClick={() => setActiveWeeklyDay(d.dayOfWeek)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      d.dayOfWeek === activeWeeklyDay
                        ? "bg-sky-600 border-sky-600 text-white"
                        : "bg-white dark:bg-[#0D1426] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {d.label.slice(0, 3)}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Type
                  </label>
                  <select
                    value={currentWeeklyTemplate.dayType}
                    onChange={(e) =>
                      updateWeeklyDay({
                        dayType: e.target.value as WeeklyDayTemplate["dayType"],
                      })
                    }
                    className="w-full px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  >
                    <option value="school_day">School Day</option>
                    <option value="coaching_day">Coaching Day</option>
                    <option value="holiday">Holiday</option>
                    <option value="weekend">Weekend</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Free (m)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={960}
                    step={15}
                    value={currentWeeklyTemplate.defaultFreeMinutes}
                    onChange={(e) =>
                      updateWeeklyDay({
                        defaultFreeMinutes: Math.max(
                          0,
                          Math.min(960, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Study Cap (m)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={480}
                    step={15}
                    value={currentWeeklyTemplate.defaultStudyMinutes}
                    onChange={(e) =>
                      updateWeeklyDay({
                        defaultStudyMinutes: Math.max(
                          0,
                          Math.min(480, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Buffer (m)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step={5}
                    value={currentWeeklyTemplate.bufferMinutes}
                    onChange={(e) =>
                      updateWeeklyDay({
                        bufferMinutes: Math.max(
                          0,
                          Math.min(60, Number(e.target.value) || 0)
                        ),
                      })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Wake
                  </label>
                  <input
                    type="time"
                    value={currentWeeklyTemplate.wakeTime}
                    onChange={(e) =>
                      updateWeeklyDay({ wakeTime: e.target.value || "06:30" })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    Sleep
                  </label>
                  <input
                    type="time"
                    value={currentWeeklyTemplate.sleepTime}
                    onChange={(e) =>
                      updateWeeklyDay({ sleepTime: e.target.value || "22:30" })
                    }
                    className="w-full px-2 py-1.5 text-xs font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                {currentWeeklyTemplate.commitments.map((c) => (
                  <div
                    key={c.id}
                    className="px-3 py-2 rounded-lg bg-white dark:bg-[#0D1426] border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                  >
                    <span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {c.label}
                      </span>{" "}
                      · <span className="capitalize">{c.flexibility}</span> ·{" "}
                      <span className="font-mono text-slate-500">
                        {c.startTime && c.endTime
                          ? `${formatTime12h(c.startTime)}–${formatTime12h(c.endTime)}`
                          : "untimed"}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateWeeklyDay({
                          commitments: currentWeeklyTemplate.commitments.filter(
                            (x) => x.id !== c.id
                          ),
                        })
                      }
                      aria-label={`Remove recurring ${c.label}`}
                      className="p-1 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <input
                  type="text"
                  value={weeklyCmtLabel}
                  onChange={(e) => setWeeklyCmtLabel(e.target.value)}
                  placeholder="Recurring commitment (e.g., Physics Tuition)"
                  className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <select
                  value={weeklyCmtCat}
                  onChange={(e) =>
                    setWeeklyCmtCat(e.target.value as CommitmentCategory)
                  }
                  className="sm:col-span-2 px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  value={weeklyCmtFlex}
                  onChange={(e) =>
                    setWeeklyCmtFlex(e.target.value as CommitmentFlexibility)
                  }
                  className="sm:col-span-2 px-2 py-1.5 text-xs bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  <option value="fixed">Fixed</option>
                  <option value="flexible">Flexible</option>
                </select>
                <input
                  type="time"
                  value={weeklyCmtStart}
                  onChange={(e) => setWeeklyCmtStart(e.target.value)}
                  className="sm:col-span-1 px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="time"
                  value={weeklyCmtEnd}
                  onChange={(e) => setWeeklyCmtEnd(e.target.value)}
                  className="sm:col-span-1 px-1.5 py-1.5 text-[11px] font-mono bg-white dark:bg-[#0D1426] border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleAddWeeklyCommitment}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};
