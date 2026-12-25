import { hasPatternEnded } from "../../src/bus/schedule/bus-schedule.rules";
import type { BusScheduleDoc } from "../../src/bus/schedule/bus-schedule.document";
import type { SequenceStop } from "../../src/bus/stops/bus-stops.types";
import { toKstDate } from "../../src/shared/kst-date.util";
import type { Issue, SplitDocuments } from "./catalog-types";

const SHOWN_MISMATCHES = 3;

type Sequences = Record<string, Record<string, SequenceStop[]>>;
type Entry = BusScheduleDoc["entries"][number];

export interface StopTimesMismatch {
  serviceId: string;
  routeType: string;
  patternId: string;
  time: string;
  message: string;
}

function stopTimesMismatch(entry: Entry, sequence: SequenceStop[] | undefined): string | null {
  if (sequence === undefined) return "stop times, but bus-stops holds no sequence for this route type";
  if (!Array.isArray(entry.stopTimes)) return `no stop times for a sequence of ${sequence.length} stops`;
  if (entry.stopTimes.length !== sequence.length) return `${entry.stopTimes.length} stop times for a sequence of ${sequence.length} stops`;
  const unknown = entry.stopTimes.findIndex((time, i) => time === null && sequence[i]?.timing !== "estimated");
  return unknown === -1 ? null : `no time at stop ${unknown}, which the sequence schedules`;
}

export function stopTimesMismatches(docs: readonly BusScheduleDoc[], sequences: Sequences): StopTimesMismatch[] {
  return docs.flatMap(({ serviceId, patternId, entries }) => {
    const byRouteType = sequences[serviceId];
    return (entries ?? []).flatMap((entry) => {
      if (byRouteType === undefined && entry.stopTimes === undefined) return [];
      const message = stopTimesMismatch(entry, byRouteType?.[entry.routeType ?? ""]);
      if (message === null) return [];
      return [{ serviceId, routeType: String(entry.routeType), patternId, time: String(entry.time), message: `${serviceId} ${entry.routeType} ${entry.time} (${patternId}): ${message}` }];
    });
  });
}

export function splitExpired(docs: BusScheduleDoc[], now: Date): SplitDocuments<BusScheduleDoc> {
  const today = toKstDate(now);
  const isExpired = (doc: BusScheduleDoc): boolean => hasPatternEnded(doc, today);
  return {
    served: docs.filter((doc) => !isExpired(doc)),
    expired: docs.filter(isExpired).map(({ serviceId, patternId, effectiveUntil }) => ({
      serviceId,
      patternId,
      effectiveUntil,
      message: `${serviceId}/${patternId} ended ${effectiveUntil}, before today ${today} (KST): it serves no date ahead, so its stop times are not checked`,
    })),
  };
}

export function timetableIssues(sequences: Sequences, docs: readonly BusScheduleDoc[] | null): Issue[] {
  if (docs === null) return [{ path: [], message: "bus_schedules was not read, so the sequences were not checked against the timetables", warning: true }];
  const bySequence = new Map<string, StopTimesMismatch[]>();
  for (const mismatch of stopTimesMismatches(docs, sequences)) {
    const key = `${mismatch.serviceId}\u0000${mismatch.routeType}`;
    bySequence.set(key, [...(bySequence.get(key) ?? []), mismatch]);
  }
  return [...bySequence].map(([key, mismatches]) => {
    const count = mismatches.length === 1 ? "1 timetable entry does not" : `${mismatches.length} timetable entries do not`;
    const shown = mismatches.slice(0, SHOWN_MISMATCHES).map((mismatch) => mismatch.message);
    const more = mismatches.length > SHOWN_MISMATCHES ? [`and ${mismatches.length - SHOWN_MISMATCHES} more`] : [];
    return { path: ["sequences", ...key.split("\u0000")], message: `${count} fit this sequence: ${[...shown, ...more].join("; ")}` };
  });
}
