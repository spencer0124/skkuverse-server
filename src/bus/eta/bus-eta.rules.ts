import moment from "moment-timezone";
import { haversineM } from "../../shared/distance.util";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import type { ScheduleDay } from "../schedule/bus-schedule.wire";
import type { EtaOptIns, ScheduleStopCatalog } from "../stops/bus-stops.types";
import type { LatLng } from "../../shared/lat-lng.types";
import type { EtaRun, EtaSequence, OffsetCheck, SequenceLength, SequenceRef } from "./bus-eta.types";

const MAX_STOP_DISTANCE_M = 150;

export function runsOfDay(day: ScheduleDay, { serviceId, routeType, sequenceLength }: SequenceRef): EtaRun[] {
  if (day.display !== "schedule") return [];
  const seen = new Set<string>();
  return day.schedule.flatMap((entry) => {
    if (entry.routeType !== routeType || typeof entry.time !== "string") return [];
    if (!Array.isArray(entry.stopTimes) || entry.stopTimes.length !== sequenceLength || seen.has(entry.time)) return [];
    seen.add(entry.time);
    const departAt = moment.tz(`${day.date} ${entry.time}`, "YYYY-MM-DD HH:mm", KST_TIME_ZONE).toDate();
    return [{ serviceId, routeType, date: day.date, time: entry.time, departAt }];
  });
}

export function toEtaSequences(catalog: Readonly<ScheduleStopCatalog>, optIns: EtaOptIns): EtaSequence[] {
  const coords = new Map(catalog.stops.map((s) => [s.id, s.coords]));
  const coordsOf = (stopId: string | undefined): LatLng => {
    const found = stopId === undefined ? undefined : coords.get(stopId);
    if (!found) throw new Error(`bus-stops: opted-in stop ${stopId} has no coordinates`);
    return found;
  };
  return [...optIns].flatMap(([serviceId, routeTypes]) =>
    routeTypes.map((routeType) => {
      const sequence = catalog.sequences[serviceId]?.[routeType];
      if (!sequence) throw new Error(`bus-stops: no ${serviceId} ${routeType} sequence to estimate`);
      return { serviceId, routeType, stops: sequence.map((stop) => coordsOf(stop.stopId)) };
    }),
  );
}

export function toSequenceLength(sequences: readonly EtaSequence[]): SequenceLength {
  const lengths = new Map(sequences.map((s) => [`${s.serviceId}|${s.routeType}`, s.stops.length]));
  return (serviceId, routeType) => lengths.get(`${serviceId}|${routeType}`);
}

export function orderAndTotalIssue(offsets: readonly number[], { routeTotal, maxMismatch, unit }: OffsetCheck): string | null {
  for (const [index, offset] of offsets.entries()) {
    const previous = offsets[index - 1];
    if (previous !== undefined && offset < previous) return `stop ${index} is reached before stop ${index - 1} (${offset} ${unit} < ${previous} ${unit})`;
  }
  const total = offsets.at(-1);
  if (total === undefined || Math.abs(total - routeTotal) <= maxMismatch) return null;
  return `the stop times add up to ${total} ${unit} but the route total is ${routeTotal} ${unit}`;
}

export function stopDistanceIssue(stop: LatLng, point: LatLng, index: number): string | null {
  const meters = haversineM(point, stop);
  if (meters <= MAX_STOP_DISTANCE_M) return null;
  return `stop ${index} is ${Math.round(meters)} m from where the route places it (limit ${MAX_STOP_DISTANCE_M} m)`;
}
