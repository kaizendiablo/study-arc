import type {
  ClarificationPrompt,
  CommitmentCategory,
  CommitmentFlexibility,
  CommitmentItem,
  DailyAvailabilityRecord,
  DayScheduleType,
  ProposedScheduleBlock,
  TimeWindowMinutes,
  WeeklyAvailabilityProfileRecord,
  WeeklyDayTemplate,
} from "../types";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const WORD_NUMBERS: Record<string, number> = {
  half: 0.5,
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  "forty-five": 45,
  fifty: 50,
  sixty: 60,
  ninety: 90,
};

let seqCounter = 0;
export function nextAvailabilityId(prefix = "cmt"): string {
  seqCounter += 1;
  return `${prefix}-${Date.now()}-${seqCounter}-${Math.random().toString(36).slice(2, 6)}`;
}

export function timeToMinutes(hhmm: string | null | undefined): number | null {
  if (!hhmm || typeof hhmm !== "string") return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTime12h(hhmm: string | null | undefined): string {
  const mins = timeToMinutes(hhmm);
  if (mins === null) return "Flexible";
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return m === 0 ? `${h12} ${period}` : `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function formatDurationLabel(minutes: number | null | undefined): string {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) {
    return "TBD";
  }
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function getDayOfWeekFromIso(dateIso: string): 0 | 1 | 2 | 3 | 4 | 5 | 6 {
  const d = new Date(`${dateIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return 1;
  return d.getDay() as 0 | 1 | 2 | 3 | 4 | 5 | 6;
}

export function createDefaultWeeklyAvailabilityProfile(): WeeklyAvailabilityProfileRecord {
  const now = new Date().toISOString();
  const days: WeeklyDayTemplate[] = DAY_NAMES.map((label, idx) => {
    const dayOfWeek = idx as 0 | 1 | 2 | 3 | 4 | 5 | 6;
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isCoachingDay = dayOfWeek === 2 || dayOfWeek === 4 || dayOfWeek === 6;

    const commitments: CommitmentItem[] = [];
    if (!isWeekend) {
      commitments.push({
        id: `rec-school-${dayOfWeek}`,
        label: "School Hours (editable default)",
        category: "school",
        flexibility: "fixed",
        startTime: "08:00",
        endTime: "14:00",
        durationMinutes: 360,
        source: "recurring",
      });
    }
    if (isCoachingDay) {
      commitments.push({
        id: `rec-coaching-${dayOfWeek}`,
        label: "Coaching / Tuition (editable default)",
        category: "coaching",
        flexibility: "fixed",
        startTime: isWeekend ? "10:00" : "16:30",
        endTime: isWeekend ? "12:00" : "18:30",
        durationMinutes: 120,
        source: "recurring",
      });
    }

    return {
      dayOfWeek,
      label,
      dayType: isWeekend ? "weekend" : isCoachingDay ? "coaching_day" : "school_day",
      defaultFreeMinutes: isWeekend ? 300 : isCoachingDay ? 150 : 210,
      defaultStudyMinutes: isWeekend ? 180 : isCoachingDay ? 90 : 120,
      sleepMinutes: 480,
      bufferMinutes: 15,
      wakeTime: isWeekend ? "07:30" : "06:30",
      sleepTime: "22:30",
      commitments,
    };
  });

  return {
    id: "main",
    days,
    updatedAt: now,
  };
}

export function buildDailyFromWeeklyTemplate(
  dateIso: string,
  weeklyProfile: WeeklyAvailabilityProfileRecord
): DailyAvailabilityRecord {
  const dow = getDayOfWeekFromIso(dateIso);
  const tpl =
    weeklyProfile.days.find((d) => d.dayOfWeek === dow) ??
    createDefaultWeeklyAvailabilityProfile().days[dow];

  return {
    date: dateIso,
    dayType: tpl.dayType,
    totalFreeMinutes: tpl.defaultFreeMinutes,
    declaredStudyMinutes: tpl.defaultStudyMinutes,
    sleepMinutes: tpl.sleepMinutes,
    bufferMinutes: tpl.bufferMinutes,
    wakeTime: tpl.wakeTime,
    sleepTime: tpl.sleepTime,
    isOverride: false,
    commitments: tpl.commitments.map((c) => ({ ...c })),
    clarifications: [],
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Resolves effective availability for a date.
 * Temporary daily overrides take precedence WITHOUT modifying the recurring weekly profile.
 */
export function resolveEffectiveDailyAvailability(params: {
  dateIso: string;
  weeklyProfile?: WeeklyAvailabilityProfileRecord | null;
  dailyRecords?: DailyAvailabilityRecord[];
}): DailyAvailabilityRecord {
  const profile = params.weeklyProfile ?? createDefaultWeeklyAvailabilityProfile();
  const existingOverride = params.dailyRecords?.find(
    (r) => r.date === params.dateIso && r.isOverride
  );
  if (existingOverride) {
    return existingOverride;
  }
  const existingSaved = params.dailyRecords?.find((r) => r.date === params.dateIso);
  if (existingSaved) {
    return existingSaved;
  }
  return buildDailyFromWeeklyTemplate(params.dateIso, profile);
}

export function getCommitmentDurationMinutes(item: CommitmentItem): number {
  if (item.cancelled) return 0;
  const start = timeToMinutes(item.startTime);
  const end = timeToMinutes(item.endTime);
  if (start !== null && end !== null && end > start) {
    return end - start;
  }
  if (
    typeof item.durationMinutes === "number" &&
    Number.isFinite(item.durationMinutes) &&
    item.durationMinutes > 0
  ) {
    return Math.round(item.durationMinutes);
  }
  return 0;
}

export function hasTimeOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Computes unblocked clock windows between wakeTime and sleepTime,
 * strictly excluding every non-cancelled FIXED commitment plus bufferMinutes padding.
 */
export function findFreeStudySlots(params: {
  wakeTime: string;
  sleepTime: string;
  commitments: CommitmentItem[];
  bufferMinutes: number;
  minSlotMinutes?: number;
}): TimeWindowMinutes[] {
  const wakeMin = timeToMinutes(params.wakeTime) ?? 6 * 60 + 30;
  const rawSleepMin = timeToMinutes(params.sleepTime) ?? 22 * 60 + 30;
  const sleepMin = rawSleepMin > wakeMin ? rawSleepMin : 23 * 60;
  const buffer = Math.max(0, Math.min(60, Math.round(params.bufferMinutes || 0)));
  const minSlot = params.minSlotMinutes ?? 15;

  const blockedIntervals: Array<{ start: number; end: number }> = [];
  for (const c of params.commitments) {
    if (c.cancelled || c.flexibility !== "fixed") continue;
    const s = timeToMinutes(c.startTime);
    const e = timeToMinutes(c.endTime);
    if (s !== null && e !== null && e > s) {
      blockedIntervals.push({
        start: Math.max(wakeMin, s - buffer),
        end: Math.min(sleepMin, e + buffer),
      });
    }
  }

  blockedIntervals.sort((a, b) => a.start - b.start);

  // Merge overlapping blocked intervals
  const merged: Array<{ start: number; end: number }> = [];
  for (const iv of blockedIntervals) {
    const prev = merged[merged.length - 1];
    if (prev && iv.start <= prev.end) {
      prev.end = Math.max(prev.end, iv.end);
    } else {
      merged.push({ ...iv });
    }
  }

  const freeSlots: TimeWindowMinutes[] = [];
  let cursor = wakeMin;
  for (const blk of merged) {
    if (blk.start > cursor) {
      const dur = blk.start - cursor;
      if (dur >= minSlot) {
        freeSlots.push({
          startMin: cursor,
          endMin: blk.start,
          startTime: minutesToTime(cursor),
          endTime: minutesToTime(blk.start),
          durationMinutes: dur,
        });
      }
    }
    cursor = Math.max(cursor, blk.end);
  }
  if (sleepMin > cursor) {
    const dur = sleepMin - cursor;
    if (dur >= minSlot) {
      freeSlots.push({
        startMin: cursor,
        endMin: sleepMin,
        startTime: minutesToTime(cursor),
        endTime: minutesToTime(sleepMin),
        durationMinutes: dur,
      });
    }
  }

  return freeSlots;
}

export interface AvailabilityBudgetSummary {
  declaredStudyMinutes: number;
  totalFreeMinutes: number | null;
  fixedMinutes: number;
  fixedTimedMinutes: number;
  fixedUntimedMinutes: number;
  flexibleMinutes: number;
  bufferMinutes: number;
  sleepMinutes: number;
  unblockedClockMinutes: number;
  netUsableStudyMinutes: number;
  effectiveStudyBudgetMinutes: number;
  availabilityMode: "low" | "normal" | "high";
  freeSlots: TimeWindowMinutes[];
  conflictWarnings: string[];
  ambiguousCount: number;
}

export function calculateAvailableStudyWindow(
  availability: DailyAvailabilityRecord
): AvailabilityBudgetSummary {
  const buffer = Math.max(0, Math.min(60, Math.round(availability.bufferMinutes || 0)));
  const active = availability.commitments.filter((c) => !c.cancelled);

  let fixedMinutes = 0;
  let fixedTimedMinutes = 0;
  let fixedUntimedMinutes = 0;
  let flexibleMinutes = 0;
  let ambiguousCount = 0;

  for (const c of active) {
    const dur = getCommitmentDurationMinutes(c);
    const hasClock =
      timeToMinutes(c.startTime) !== null && timeToMinutes(c.endTime) !== null;
    if (c.ambiguous) ambiguousCount += 1;

    if (c.flexibility === "fixed") {
      fixedMinutes += dur;
      if (hasClock) fixedTimedMinutes += dur;
      else fixedUntimedMinutes += dur;
    } else {
      flexibleMinutes += dur;
    }
  }

  const freeSlots = findFreeStudySlots({
    wakeTime: availability.wakeTime,
    sleepTime: availability.sleepTime,
    commitments: availability.commitments,
    bufferMinutes: buffer,
    minSlotMinutes: 15,
  });

  const unblockedClockMinutes = freeSlots.reduce((sum, s) => sum + s.durationMinutes, 0);
  // Reserve untimed fixed commitments from unblocked clock time conservatively
  const netAfterUntimed = Math.max(0, unblockedClockMinutes - fixedUntimedMinutes);
  // Reserve buffer before the study session block(s) if there are flexible commitments
  const netUsableStudyMinutes = Math.max(
    0,
    availability.totalFreeMinutes !== null && availability.totalFreeMinutes >= 0
      ? Math.min(netAfterUntimed, Math.max(0, availability.totalFreeMinutes))
      : netAfterUntimed
  );

  const declared = Math.max(0, Math.min(480, Math.round(availability.declaredStudyMinutes || 0)));
  const conflictWarnings: string[] = [];

  if (declared > netAfterUntimed) {
    conflictWarnings.push(
      `Declared study time (${declared}m) exceeds unblocked time after fixed commitments & ${buffer}m buffers (${netAfterUntimed}m). Capped safely at ${netAfterUntimed}m.`
    );
  }
  if (
    availability.totalFreeMinutes !== null &&
    availability.totalFreeMinutes > 0 &&
    declared > availability.totalFreeMinutes
  ) {
    conflictWarnings.push(
      `Declared study time (${declared}m) exceeds declared total free time (${availability.totalFreeMinutes}m).`
    );
  }
  if (ambiguousCount > 0) {
    conflictWarnings.push(
      `${ambiguousCount} commitment${ambiguousCount === 1 ? "" : "s"} need timing or duration clarification.`
    );
  }

  const effectiveStudyBudgetMinutes = Math.max(0, Math.min(declared, netAfterUntimed));
  const availabilityMode: "low" | "normal" | "high" =
    effectiveStudyBudgetMinutes < 90
      ? "low"
      : effectiveStudyBudgetMinutes <= 180
        ? "normal"
        : "high";

  return {
    declaredStudyMinutes: declared,
    totalFreeMinutes: availability.totalFreeMinutes,
    fixedMinutes,
    fixedTimedMinutes,
    fixedUntimedMinutes,
    flexibleMinutes,
    bufferMinutes: buffer,
    sleepMinutes: availability.sleepMinutes,
    unblockedClockMinutes,
    netUsableStudyMinutes,
    effectiveStudyBudgetMinutes,
    availabilityMode,
    freeSlots,
    conflictWarnings,
    ambiguousCount,
  };
}

/**
 * Verifies zero proposed study blocks overlap any active fixed commitment.
 */
export function validateNoFixedCommitmentConflict(
  blocks: ProposedScheduleBlock[],
  commitments: CommitmentItem[]
): Array<{ blockTitle: string; commitmentLabel: string; window: string }> {
  const conflicts: Array<{
    blockTitle: string;
    commitmentLabel: string;
    window: string;
  }> = [];

  const fixedTimed = commitments
    .filter((c) => !c.cancelled && c.flexibility === "fixed")
    .map((c) => ({
      c,
      start: timeToMinutes(c.startTime),
      end: timeToMinutes(c.endTime),
    }))
    .filter((x): x is { c: CommitmentItem; start: number; end: number } => x.start !== null && x.end !== null);

  for (const blk of blocks) {
    const bs = timeToMinutes(blk.startTime);
    const be = timeToMinutes(blk.endTime);
    if (bs === null || be === null) continue;
    for (const { c, start, end } of fixedTimed) {
      if (hasTimeOverlap(bs, be, start, end)) {
        conflicts.push({
          blockTitle: blk.title,
          commitmentLabel: c.label,
          window: `${blk.startTime}–${blk.endTime} vs ${c.startTime}–${c.endTime}`,
        });
      }
    }
  }
  return conflicts;
}

/**
 * Assigns realistic clock slots (`HH:MM`–`HH:MM`) to study blocks using ONLY freeSlots
 * computed outside fixed commitments + buffers.
 */
export function assignClockSlotsToBlocks(params: {
  blocks: ProposedScheduleBlock[];
  targetDate: string;
  freeSlots: TimeWindowMinutes[];
  bufferMinutes: number;
}): ProposedScheduleBlock[] {
  if (params.freeSlots.length === 0) return params.blocks;
  const slots = params.freeSlots.map((s) => ({ ...s, cursor: s.startMin }));
  const gap = Math.max(0, Math.min(30, Math.round(params.bufferMinutes || 0)));

  return params.blocks.map((blk) => {
    if (blk.plannedDate !== params.targetDate) return blk;
    // Prefer a slot that comfortably fits the whole block
    for (const slot of slots) {
      const avail = slot.endMin - slot.cursor;
      if (avail >= blk.plannedMinutes) {
        const startMin = slot.cursor;
        const endMin = startMin + blk.plannedMinutes;
        slot.cursor = endMin + (blk.taskType === "Break" ? 0 : Math.min(gap, 10));
        return {
          ...blk,
          startTime: minutesToTime(startMin),
          endTime: minutesToTime(endMin),
        };
      }
    }
    // Otherwise place in largest remaining slot without exceeding endMin
    const best = [...slots].sort(
      (a, b) => b.endMin - b.cursor - (a.endMin - a.cursor)
    )[0];
    if (best && best.endMin - best.cursor >= 10) {
      const fitMins = Math.min(blk.plannedMinutes, best.endMin - best.cursor);
      const startMin = best.cursor;
      const endMin = startMin + fitMins;
      best.cursor = endMin;
      return {
        ...blk,
        plannedMinutes: fitMins,
        startTime: minutesToTime(startMin),
        endTime: minutesToTime(endMin),
      };
    }
    return blk;
  });
}

// ============================================================
// NATURAL LANGUAGE AVAILABILITY & COMMITMENT PARSER (OFFLINE)
// ============================================================

function parseClockToken(raw: string, fallbackPeriod?: "am" | "pm"): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/\./g, "");
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(cleaned);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const period = (m[3]?.toLowerCase() as "am" | "pm" | undefined) ?? fallbackPeriod;
  if (minute < 0 || minute > 59 || hour < 0 || hour > 23) return null;
  if (period === "pm" && hour < 12) hour += 12;
  if (period === "am" && hour === 12) hour = 0;
  if (hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function parseDurationFromClause(clause: string): number | null {
  const lower = clause.toLowerCase();
  if (/half\s+an?\s+hour/.test(lower)) return 30;
  if (/an?\s+hour\s+and\s+(?:a\s+)?half/.test(lower)) return 90;
  if (/(\d+(?:\.\d+)?)\s*(?:and\s+(?:a\s+)?half)\s*(?:hours?|hrs?)/.test(lower)) {
    const m = /(\d+(?:\.\d+)?)\s*(?:and\s+(?:a\s+)?half)\s*(?:hours?|hrs?)/.exec(lower);
    if (m) return Math.round((Number(m[1]) + 0.5) * 60);
  }

  const numHr =
    /\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/.exec(lower);
  const numMin =
    /\b(\d+)\s*(?:minutes?|mins?|m)\b/.exec(lower);
  if (numHr || numMin) {
    const hrs = numHr ? Number(numHr[1]) : 0;
    const mins = numMin ? Number(numMin[1]) : 0;
    const total = Math.round(hrs * 60 + mins);
    if (total > 0 && total <= 14 * 60) return total;
  }

  // Word number durations ("two hours", "around three hours", "thirty minutes")
  const wordHr =
    /\b(half|one|two|three|four|five|six|seven|eight|nine|ten|a|an)\s+(?:hours?|hrs?)\b/.exec(
      lower
    );
  if (wordHr) {
    const val = WORD_NUMBERS[wordHr[1]];
    if (val) return Math.round(val * 60);
  }
  const wordMin =
    /\b(fifteen|twenty|thirty|forty|forty-five|fifty|sixty|ninety)\s+(?:minutes?|mins?)\b/.exec(
      lower
    );
  if (wordMin) {
    const val = WORD_NUMBERS[wordMin[1]];
    if (val) return val;
  }
  return null;
}

function parseTimeRangeFromClause(clause: string): {
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number | null;
} {
  // Pattern: "from 4 to 6 pm" / "4:30 pm - 6:00 pm" / "8am to 2pm"
  const rangeMatch =
    /(?:from\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:to|-|–)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i.exec(
      clause
    );
  if (rangeMatch) {
    const endRaw = rangeMatch[2];
    const endPeriodMatch = /(am|pm)/i.exec(endRaw);
    const startRaw = rangeMatch[1];
    const startPeriodMatch = /(am|pm)/i.exec(startRaw);
    const endPeriod = endPeriodMatch?.[1].toLowerCase() as "am" | "pm" | undefined;
    const inferredStartPeriod =
      (startPeriodMatch?.[1].toLowerCase() as "am" | "pm" | undefined) ?? endPeriod;
    const s = parseClockToken(startRaw, inferredStartPeriod);
    const e = parseClockToken(endRaw, endPeriod);
    const sMin = timeToMinutes(s);
    const eMin = timeToMinutes(e);
    if (s && e && sMin !== null && eMin !== null && eMin > sMin) {
      return { startTime: s, endTime: e, durationMinutes: eMin - sMin };
    }
  }

  // Pattern: "until 2 PM" / "till 2:30pm"
  const untilMatch = /(?:until|till|upto|up\s+to)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i.exec(
    clause
  );
  if (untilMatch) {
    const raw = untilMatch[1];
    const endPeriod = /(am|pm)/i.exec(raw)?.[1].toLowerCase() as "am" | "pm" | undefined;
    const e = parseClockToken(raw, endPeriod ?? "pm");
    return { startTime: null, endTime: e, durationMinutes: null };
  }

  // Pattern: "at 5 PM" / "after 6 PM"
  const startMatch = /(?:at|starting|from|after)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm))/i.exec(
    clause
  );
  if (startMatch) {
    const s = parseClockToken(startMatch[1]);
    return { startTime: s, endTime: null, durationMinutes: null };
  }

  return { startTime: null, endTime: null, durationMinutes: null };
}

function classifyClauseCategory(lower: string): {
  category: CommitmentCategory;
  flexibility: CommitmentFlexibility;
  defaultLabel: string;
} {
  if (/\b(school|college|class|classes|lecture)\b/.test(lower)) {
    return { category: "school", flexibility: "fixed", defaultLabel: "School" };
  }
  if (/\b(coaching|tuition|tution|academy|institute)\b/.test(lower)) {
    return {
      category: "coaching",
      flexibility: "fixed",
      defaultLabel: "Coaching / Tuition",
    };
  }
  if (/\b(shop|store|business|counter|work at shop|help at the shop)\b/.test(lower)) {
    return {
      category: "shop",
      flexibility: "fixed",
      defaultLabel: "Shop / Business Responsibility",
    };
  }
  if (/\b(family|parents|chores|relative|home work|household|dinner|guest)\b/.test(lower)) {
    return {
      category: "family",
      flexibility: "fixed",
      defaultLabel: "Family Responsibility",
    };
  }
  if (/\b(personal project|personal work|side project|project|errand|personal)\b/.test(lower)) {
    return {
      category: "personal_project",
      flexibility: "flexible",
      defaultLabel: "Personal Work / Project",
    };
  }
  if (/\b(travel|commute|bus|metro|drive|transit)\b/.test(lower)) {
    return { category: "travel", flexibility: "fixed", defaultLabel: "Travel Time" };
  }
  if (/\b(sleep|nap|rest)\b/.test(lower)) {
    return { category: "sleep_rest", flexibility: "fixed", defaultLabel: "Sleep / Rest" };
  }
  return { category: "other", flexibility: "flexible", defaultLabel: "Commitment" };
}

export interface ParsedAvailabilityResult {
  declaredStudyMinutes: number | null;
  totalFreeMinutes: number | null;
  sleepMinutes: number | null;
  dayTypeHint: DayScheduleType | null;
  commitments: CommitmentItem[];
  cancelledCategories: CommitmentCategory[];
  clarifications: ClarificationPrompt[];
  rescheduleSignal:
    | "none"
    | "less_time"
    | "more_time"
    | "unexpected_work"
    | "cancelled_commitment"
    | "extra_assignment";
  summaryNotes: string[];
}

/**
 * Parses natural-language student availability & commitments offline.
 * Example:
 * "I have school until 2 PM, need to help at the shop for two hours, have some personal work and can study for around three hours."
 */
export function parseNaturalLanguageAvailability(
  text: string,
  defaults?: { wakeTime?: string }
): ParsedAvailabilityResult {
  const cleaned = text.trim();
  if (!cleaned) {
    return {
      declaredStudyMinutes: null,
      totalFreeMinutes: null,
      sleepMinutes: null,
      dayTypeHint: null,
      commitments: [],
      cancelledCategories: [],
      clarifications: [
        {
          id: nextAvailabilityId("clar"),
          field: "general",
          question:
            "Enter your day's commitments or available study time (for example: school until 2 PM, shop work 2 hours, can study 3 hours).",
        },
      ],
      rescheduleSignal: "none",
      summaryNotes: [],
    };
  }

  const lowerFull = cleaned.toLowerCase();
  const summaryNotes: string[] = [];
  let rescheduleSignal: ParsedAvailabilityResult["rescheduleSignal"] = "none";

  if (/\b(unexpected|sudden|emergency|urgent)\b/.test(lowerFull)) {
    rescheduleSignal = "unexpected_work";
    summaryNotes.push("Detected unexpected commitment — dynamic reschedule recommended.");
  } else if (/\b(cancel(?:led|ed)?|no\s+(?:school|coaching|tuition|class))\b/.test(lowerFull)) {
    rescheduleSignal = "cancelled_commitment";
    summaryNotes.push("Detected cancelled commitment — freed time available for reschedule.");
  } else if (/\b(extra\s+assignment|homework|submission|school\s+assignment)\b/.test(lowerFull)) {
    rescheduleSignal = "extra_assignment";
    summaryNotes.push("Detected extra assignment — rebalance pending study plan.");
  } else if (/\b(less\s+free\s+time|less\s+time|tight\s+schedule|only\s+have)\b/.test(lowerFull)) {
    rescheduleSignal = "less_time";
    summaryNotes.push("Detected reduced availability — switching to high-priority triage.");
  } else if (/\b(more\s+(?:free\s+)?time|extra\s+\w+\s+hour|free\s+today|holiday)\b/.test(lowerFull)) {
    rescheduleSignal = "more_time";
    summaryNotes.push("Detected extra free time — can expand practice safely.");
  }

  let dayTypeHint: DayScheduleType | null = null;
  if (/\b(holiday|day off|no school)\b/.test(lowerFull)) {
    dayTypeHint = "holiday";
  } else if (/\b(coaching|tuition)\b/.test(lowerFull) && !/\bcancel/.test(lowerFull)) {
    dayTypeHint = "coaching_day";
  } else if (/\bschool\b/.test(lowerFull) && !/\bno school\b/.test(lowerFull)) {
    dayTypeHint = "school_day";
  }

  // Split sentence into meaningful clauses on commas, semicolons, "and", "but", "then", periods
  const clauses = cleaned
    .split(/(?:[,;.]|\b(?:and|but|then|also)\b)+/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 3);

  let declaredStudyMinutes: number | null = null;
  let totalFreeMinutes: number | null = null;
  let sleepMinutes: number | null = null;
  const cancelledCategories: CommitmentCategory[] = [];
  const commitments: CommitmentItem[] = [];
  const clarifications: ClarificationPrompt[] = [];

  for (const clause of clauses) {
    const lower = clause.toLowerCase();

    // Detect cancellations ("no coaching today", "coaching cancelled", "shop closed")
    if (
      /\b(cancel(?:led|ed)?|off\s+today|closed\s+today|skipped|no\s+(?:school|coaching|tuition|shop|class))\b/.test(
        lower
      )
    ) {
      const cat = classifyClauseCategory(lower).category;
      if (cat !== "other" && !cancelledCategories.includes(cat)) {
        cancelledCategories.push(cat);
        summaryNotes.push(`Marked ${cat.replace("_", " ")} as cancelled for this day.`);
      }
      continue;
    }

    // Detect declared study budget ("can study for around three hours", "study 2h")
    if (/\b(study|studying|revise|revision|prep(?:are)?)\b/.test(lower)) {
      const dur = parseDurationFromClause(lower);
      if (dur !== null) {
        declaredStudyMinutes = dur;
        summaryNotes.push(`Declared study availability: ${formatDurationLabel(dur)}.`);
      } else {
        clarifications.push({
          id: nextAvailabilityId("clar"),
          field: "studyBudget",
          question: `How much time can you realistically study for "${clause}"?`,
        });
      }
      continue;
    }

    // Detect declared total free time ("have 4 hours free", "total free time is 5 hrs")
    if (/\bfree\s+time\b|\bhours?\s+free\b|\bmins?\s+free\b/.test(lower)) {
      const dur = parseDurationFromClause(lower);
      if (dur !== null) {
        totalFreeMinutes = dur;
        summaryNotes.push(`Total free time noted: ${formatDurationLabel(dur)}.`);
      }
      continue;
    }

    const { category, flexibility, defaultLabel } = classifyClauseCategory(lower);
    const hasExplicitActivity =
      category !== "other" || /\b(work|help|meeting|appointment|assignment|event|duty)\b/.test(lower);
    if (!hasExplicitActivity) continue;

    const range = parseTimeRangeFromClause(clause);
    const explicitDur = range.durationMinutes ?? parseDurationFromClause(clause);

    if (category === "sleep_rest" && explicitDur !== null && /\bsleep\b/.test(lower)) {
      sleepMinutes = explicitDur;
      summaryNotes.push(`Sleep requirement set to ${formatDurationLabel(explicitDur)}.`);
      continue;
    }

    let startTime = range.startTime;
    let endTime = range.endTime;
    let durationMinutes = explicitDur;
    let ambiguous = false;
    let ambiguityReason: string | undefined;

    // Special smart handling for "school until 2 PM" -> start defaults conservatively to wakeTime for preview, flagged for confirm
    if (category === "school" && !startTime && endTime) {
      startTime = defaults?.wakeTime ?? "08:00";
      const sMin = timeToMinutes(startTime);
      const eMin = timeToMinutes(endTime);
      if (sMin !== null && eMin !== null && eMin > sMin) {
        durationMinutes = eMin - sMin;
      }
      ambiguous = true;
      ambiguityReason = `School end time detected (${formatTime12h(endTime)}); assumed start at ${formatTime12h(startTime)} — confirm start time.`;
    } else if (!startTime && !endTime && durationMinutes === null) {
      ambiguous = true;
      ambiguityReason = `Duration and timing not specified for "${defaultLabel}".`;
    } else if (durationMinutes !== null && !startTime && !endTime) {
      // Duration known, clock timing unknown (common for flexible or untimed shop/family work)
      if (flexibility === "fixed") {
        ambiguous = true;
        ambiguityReason = `Exact start/end time not specified for "${defaultLabel}" (${formatDurationLabel(durationMinutes)}).`;
      }
    }

    const item: CommitmentItem = {
      id: nextAvailabilityId("cmt"),
      label:
        defaultLabel === "Commitment"
          ? clause.replace(/^(?:i\s+have|need\s+to|have|got|there\s+is)\s+/i, "").slice(0, 60)
          : defaultLabel,
      category,
      flexibility,
      startTime,
      endTime,
      durationMinutes,
      ambiguous,
      ambiguityReason,
      source: "natural_language",
    };

    commitments.push(item);

    if (ambiguous && ambiguityReason) {
      clarifications.push({
        id: nextAvailabilityId("clar"),
        commitmentId: item.id,
        field:
          durationMinutes === null
            ? "durationMinutes"
            : !startTime
              ? "startTime"
              : "endTime",
        question:
          category === "school" && endTime
            ? `School ends at ${formatTime12h(endTime)}. What time does school start? (Currently assumed ${formatTime12h(startTime)})`
            : durationMinutes === null
              ? `How long will "${item.label}" take, and at what time is it scheduled?`
              : `What start/end time is "${item.label}" (${formatDurationLabel(durationMinutes)}) scheduled for?`,
      });
    }
  }

  return {
    declaredStudyMinutes,
    totalFreeMinutes,
    sleepMinutes,
    dayTypeHint,
    commitments,
    cancelledCategories,
    clarifications,
    rescheduleSignal,
    summaryNotes,
  };
}
