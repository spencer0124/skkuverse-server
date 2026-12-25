import fs from "node:fs";
import path from "node:path";
import type { BusScheduleDoc } from "../../../src/bus/schedule/bus-schedule.document";

const FIXTURES = path.join(__dirname, "../../nest/bus/fixtures");

type Entry = Omit<BusScheduleDoc["entries"][number], "index">;

export interface Timetable {
  effectiveFrom: string;
  effectiveUntil?: string;
  patterns: Array<{ patternId: string; days: number[]; serviceIds: string[]; entries: Entry[] }>;
}

export function timetableDocuments({ effectiveFrom, effectiveUntil, patterns }: Timetable): BusScheduleDoc[] {
  return patterns.flatMap(({ patternId, days, serviceIds, entries }) =>
    serviceIds.map((serviceId) => ({
      serviceId,
      patternId,
      days: [...days],
      effectiveFrom,
      entries: entries.map((entry, i) => ({ index: i + 1, ...entry })),
      ...(effectiveUntil !== undefined && { effectiveUntil }),
    })),
  );
}

const frozen = (name: "campus" | "commute"): BusScheduleDoc[] =>
  timetableDocuments(JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}-schedule.frozen.json`), "utf8")) as Timetable);

export const frozenCommuteDocuments = (): BusScheduleDoc[] => frozen("commute");

export const frozenTimetableDocuments = (): BusScheduleDoc[] => [...frozen("campus"), ...frozenCommuteDocuments()];
