import { toCall } from "../../shared/call.util";
import { toKstInstant } from "../../shared/kst-date.util";
import type { ServedStop } from "../bus.wire";
import type { LiveGroup } from "../live/bus-live.wire";
import type { FoundStop, ShuttleStopRoute, StopRoute } from "../stop-index/bus-stop-index.types";
import type { LiveEntry, RunCall, StopBlock, TimetableArrival, TimetableEntry } from "./bus-stop-arrivals.types";

function toPoleBlock(stop: FoundStop): StopBlock {
  const { id, poles, coords } = stop;
  const [pole] = poles;
  if (!pole) throw new Error(`bus-stops: stop ${id} is neither a local stop nor a pole, which the stop index never builds`);
  return { id, name: pole.stationName, ...(coords && { coords }), arsIds: poles.flatMap((each) => each.arsId ?? []), stopAreaId: stop.stopAreaId ?? null };
}

export function toStopBlock(stop: FoundStop, record: ServedStop | null): StopBlock {
  if (record === null) return toPoleBlock(stop);
  const arsIds = stop.localStop?.arsIds;
  return { ...record, ...(record.coords === undefined && stop.coords && { coords: stop.coords }), ...(arsIds && { arsIds: [...arsIds] }), stopAreaId: stop.stopAreaId ?? null };
}

export function toLiveEntry(
  { groupId, stationIndex }: Pick<StopRoute, "groupId"> & { stationIndex: number },
  group: LiveGroup,
  { label, towards, direction, action }: Pick<LiveEntry, "label" | "towards" | "direction" | "action">,
): LiveEntry {
  const station = group.stations.find((candidate) => candidate.stationIndex === stationIndex);
  const arrivals = station?.arrivals ?? [];
  const namedIds = new Set(arrivals.map(({ vehicleId }) => vehicleId));
  return {
    kind: "live",
    ...{ groupId, label, stationIndex, towards, direction, action },
    ...{ stationsVersion: group.stationsVersion, updatedAt: group.updatedAt },
    operation: station?.operation ?? "noData",
    vehicles: group.vehicles.filter(({ id }) => namedIds.has(id)),
    arrivals,
  };
}

export function toTimetableEntry(
  { groupId, serviceId, routeType, action }: ShuttleStopRoute,
  { label, headsign }: { label: string; headsign: string },
  { operation, arrivals }: Pick<TimetableEntry, "operation" | "arrivals">,
): TimetableEntry {
  const headed = arrivals.map((arrival) => ({ ...arrival, headsign }));
  return { kind: "timetable", groupId, label, serviceId, routeType, action, operation, vehicles: [], arrivals: headed };
}

export function toTimetableArrival(call: RunCall): TimetableArrival {
  return { ...toCall(call), runDepartureAt: toKstInstant(call.runDepartureAt.getTime()) };
}
