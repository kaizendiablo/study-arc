import { timeToMinutes } from "../../planner/availabilityEngine";
import type { CommitmentCategory, DayScheduleType } from "../../types";

export const CATEGORIES: Array<{ value: CommitmentCategory; label: string }> = [
  { value: "school", label: "School" },
  { value: "coaching", label: "Coaching / Tuition" },
  { value: "shop", label: "Shop / Business" },
  { value: "family", label: "Family" },
  { value: "personal_project", label: "Personal Project" },
  { value: "travel", label: "Travel" },
  { value: "sleep_rest", label: "Sleep / Rest" },
  { value: "other", label: "Other" },
];

export const DAY_TYPES: Array<{ value: DayScheduleType; label: string }> = [
  { value: "school_day", label: "School Day" },
  { value: "coaching_day", label: "Coaching Day" },
  { value: "holiday", label: "Holiday" },
  { value: "weekend", label: "Weekend" },
  { value: "custom", label: "Custom Override" },
];

export const QUICK_CHANGES: Array<{
  label: string;
  prompt: string;
  trigger: string;
}> = [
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

export const EXAMPLE_PLACEHOLDER =
  "I have school until 2 PM, need to help at the shop for two hours, have some personal work and can study for around three hours.";

export interface AvailabilityNotice {
  type: "info" | "success" | "warning";
  text: string;
}

export function computeDurationBetween(
  startTime?: string | null,
  endTime?: string | null
): number | null {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (s !== null && e !== null && e > s) return e - s;
  return null;
}
