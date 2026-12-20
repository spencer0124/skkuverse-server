import type { ScheduleEntry } from "./bus-schedule.wire";

export interface BusScheduleDoc {
  serviceId: string;
  patternId: string;
  days: number[];
  entries: ScheduleEntry[];
  effectiveFrom?: string;
  effectiveUntil?: string;
}

export interface OverrideNotice {
  style: "info" | "warning" | "error" | string;
  text: string;
}

interface BusOverrideFields {
  serviceId: string;
  date: string;
  label?: string | null;
  notices: OverrideNotice[];
}

export type BusOverrideDoc =
  | (BusOverrideFields & { type: "replace"; entries: ScheduleEntry[] })
  | (BusOverrideFields & { type: "noService"; entries?: ScheduleEntry[] });
