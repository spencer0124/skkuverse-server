import { t } from "../../infra/i18n";
import type { PublishedRun } from "../shuttle-facts/bus-shuttle-facts.document";
import type { PeriodClass, PeriodDay } from "../shuttle-facts/bus-shuttle-facts.types";
import type { BusScheduleDoc } from "./bus-schedule.document";
import type { TimetableDay } from "./bus-schedule.types";
import type { ScheduleEntry } from "./bus-schedule.wire";

// WHY: one week serves every language, as its labels and the service notices do, which are Korean.
const WEEK_LANG = "ko";
const NOTES_SEPARATOR = " · ";

export function toStoredTimetableDay(pattern: BusScheduleDoc | undefined): TimetableDay | undefined {
  if (!pattern) return undefined;
  return { entries: pattern.entries.map((entry) => ({ ...entry, basis: "posted" })), notices: [] };
}

// SEE: docs/decisions/0015-campus-shuttles.md ("D9. A day resolves from the published periods")
export function toPublishedTimetableDay(day: PeriodDay): TimetableDay | undefined {
  if (day.kind === "none" || day.kind === "ended" || day.runs.length === 0) return undefined;
  const { kind, periodClass } = day;
  const entries = day.runs.map((run, position) => (kind === "previous" ? toCarriedEntry(run, position, periodClass) : toEntry(run, position)));
  if (!entries.some(({ basis }) => basis === "previous")) return { entries, notices: [] };
  return { entries, notices: [{ style: "info", text: t(`schedule.notPosted.${periodClass}`, WEEK_LANG), source: "service" }] };
}

function toEntry({ time, routeType, busCount, notes, stopTimes, basis }: PublishedRun, position: number): ScheduleEntry {
  return { index: position + 1, time, routeType, busCount, notes, stopTimes, basis };
}

function toCarriedEntry(run: PublishedRun, position: number, periodClass: PeriodClass): ScheduleEntry {
  const sourceText = t(`schedule.previousTimetable.${periodClass}`, WEEK_LANG);
  return { ...toEntry(run, position), notes: [sourceText, run.notes].filter(Boolean).join(NOTES_SEPARATOR), basis: "previous" };
}
