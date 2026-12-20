import moment from "moment-timezone";
import { t } from "../../../infra/i18n";
import type { SupportedLang } from "../../../infra/types";
import { KST_TIME_ZONE } from "../../../shared/time-zone.constants";
import type { ScheduleDay, ScheduleEntry, SmartSchedule } from "../../schedule/bus-schedule.wire";
import type { SequenceStop } from "../../stops/bus-stops.types";
import { floorAtScheduledStops, runKey, toStopAt, toTimetableAt } from "./bus-eta-smart.rules";
import type { EstimateInputs, ServedEstimate, ShuttleRun } from "./bus-eta-smart.types";

const MINUTE_MS = 60_000;

type StoredRun = { departureAt: Date; storedAts: Array<Date | null>; sequence: readonly SequenceStop[] | undefined };

function toEstimatedAts({ departureAt, storedAts, sequence }: StoredRun, estimate: ServedEstimate | undefined): Array<Date | null> | null {
  if (!sequence || !estimate || storedAts.length !== sequence.length || estimate.offsetsSec.length !== sequence.length) return null;
  const scheduledOffsetsSec = storedAts.map((at, index) => (sequence[index]?.timing === "scheduled" && at !== null ? (at.getTime() - departureAt.getTime()) / 1000 : null));
  return floorAtScheduledStops(estimate.offsetsSec, scheduledOffsetsSec).map((offsetSec, index) =>
    sequence[index]?.timing === "estimated" ? new Date(departureAt.getTime() + Math.round(offsetSec / 60) * MINUTE_MS) : (storedAts[index] ?? null),
  );
}

type RunEntry = { runId: string; routeType: string; date: string; time: string; stopTimes: ScheduleEntry["stopTimes"] };
type DayEnds = Pick<ShuttleRun, "isFirstOfDay" | "isLastOfDay">;

function toRun({ runId, routeType, date, time, stopTimes: stored }: RunEntry, { isFirstOfDay, isLastOfDay }: DayEnds, inputs: EstimateInputs): ShuttleRun {
  const departureAt = toTimetableAt(date, time);
  const storedAts = (Array.isArray(stored) ? stored : []).map((at) => (typeof at === "string" ? toStopAt(departureAt, date, at) : null));
  const sequence = inputs.routeTypes.includes(routeType) ? inputs.sequences[routeType] : undefined;
  const served = inputs.estimates.get(runId);
  const shownAts = toEstimatedAts({ departureAt, storedAts, sequence }, served);
  const latestAts = toEstimatedAts({ departureAt, storedAts, sequence }, inputs.latestEstimates?.get(runId));
  const isEstimatedStop = (index: number) => sequence?.[index]?.timing === "estimated";
  const stopTimes = storedAts.map((at, index) => ({
    shownAt: shownAts && isEstimatedStop(index) ? (shownAts[index] ?? null) : at,
    isEstimated: shownAts !== null && isEstimatedStop(index),
    latestEstimateAt: latestAts && isEstimatedStop(index) ? (latestAts[index] ?? null) : null,
    timetableAt: at,
  }));
  return { runId, routeType, date, departureAt, isFirstOfDay, isLastOfDay, stopTimes, estimate: shownAts && served ? { source: served.source, updatedAt: served.updatedAt } : null };
}

export function toDayRuns(serviceId: string, { date, schedule: entries }: Pick<ScheduleDay, "date" | "schedule">, inputs: EstimateInputs): Array<ShuttleRun | null> {
  const departuresOf = (routeType: string) => entries.flatMap((entry) => (entry.routeType === routeType && typeof entry.time === "string" ? [entry.time] : [])).sort();
  return entries.map(({ routeType, time, stopTimes }) => {
    if (typeof routeType !== "string" || typeof time !== "string") return null;
    const departures = departuresOf(routeType);
    const dayEnds = { isFirstOfDay: time === departures[0], isLastOfDay: time === departures.at(-1) };
    return toRun({ runId: runKey({ serviceId, routeType, date, time }), routeType, date, time, stopTimes }, dayEnds, inputs);
  });
}

const toTimetableTime = (at: Date): string => moment(at).tz(KST_TIME_ZONE).format("HH:mm");

function withRunTimes(entry: ScheduleEntry, run: ShuttleRun | null): ScheduleEntry {
  if (!run?.estimate || !Array.isArray(entry.stopTimes)) return entry;
  return {
    ...entry,
    stopTimes: entry.stopTimes.map((stored, index) => {
      const stopTime = run.stopTimes[index];
      return stopTime?.isEstimated && stopTime.shownAt ? toTimetableTime(stopTime.shownAt) : stored;
    }),
    eta: { source: run.estimate.source, updatedAt: run.estimate.updatedAt.toISOString() },
  };
}

export function applyEstimates(result: SmartSchedule, inputs: EstimateInputs): SmartSchedule {
  return {
    ...result,
    days: result.days.map((day) => {
      const runs = toDayRuns(result.serviceId, day, inputs);
      return { ...day, schedule: day.schedule.map((entry, index) => withRunTimes(entry, runs[index] ?? null)) };
    }),
  };
}

export function withStatusMessage(result: SmartSchedule, lang: SupportedLang): SmartSchedule {
  if (result.status === "active") return { ...result };
  return { ...result, message: t(`schedule.${result.status}`, lang) };
}
