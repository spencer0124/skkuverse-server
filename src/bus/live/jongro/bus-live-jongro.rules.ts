import type { StopCall } from "../../../shared/call.types";
import type { Operation, Vehicle } from "../../bus.wire";
import type { JongroBusType } from "../../cache/bus-cache.document";
import type { TimedArrival } from "../../realtime/arrival/bus-realtime-arrival.types";
import type { JongroReading } from "../../realtime/group/bus-realtime-group.types";
import type { RealtimeArrival } from "../../realtime/group/bus-realtime-group.wire";
import { MAX_STATION_ARRIVALS } from "../bus-live.constants";
import { STANDING_CALL, STATUS_BY_STATE } from "./bus-live-jongro.constants";
import type { JongroVehicleStates } from "./bus-live-jongro.types";

const SECOND_MS = 1000;

function toExpectedArrivalAt({ arrival, travelSeconds }: TimedArrival, madeAtMs: number | null): Date | null {
  const isTimed = arrival.state === "running" || arrival.state === "arriving";
  return isTimed && madeAtMs !== null && travelSeconds !== null ? new Date(madeAtMs + travelSeconds * SECOND_MS) : null;
}

function toLiveStopsAway(topisStopsAway: number | null): number | null {
  return topisStopsAway === null ? null : topisStopsAway + 1;
}

export function toJongroCall(slot: TimedArrival, madeAtMs: number | null): StopCall | null {
  const { bus, arrival } = slot;
  const stated = STATUS_BY_STATE[arrival.state];
  if (stated === null) return null;
  const expectedArrivalAt = toExpectedArrivalAt(slot, madeAtMs);
  return {
    status: stated === "enRoute" && expectedArrivalAt === null ? "unknown" : stated,
    expectedArrivalAt,
    ...{ expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: null },
    basis: "provider",
    stopsAway: toLiveStopsAway(arrival.stopsAway),
    isLastRun: arrival.isLastBus,
    vehicleId: arrival.stopsAway === null ? null : bus.vehId,
    ...{ providerText: bus.arrmsg, runId: null, headsign: null, isFirstRun: null, isExpress: null },
  };
}

// TOPIS flags the last bus per row, and one bus's rows can disagree.
export function toVehicleStates({ rows, positions }: Pick<JongroReading, "rows" | "positions">): JongroVehicleStates {
  const standing = positions.filter(({ tracking }) => tracking.status === "atStop");
  const namedSlots = rows.flatMap(({ slots }) => slots).filter(({ arrival }) => arrival.stopsAway !== null);
  return {
    standingStationIndexById: new Map(standing.map(({ position }) => [position.vehicleId, Number(position.sequence) - 1])),
    lastBusIds: new Set(namedSlots.filter(({ arrival }) => arrival.isLastBus).map(({ bus }) => bus.vehId)),
    namedVehicleIds: new Set(namedSlots.map(({ bus }) => bus.vehId)),
  };
}

export function withVehicleState(call: StopCall, { lastBusIds }: JongroVehicleStates): StopCall {
  return call.vehicleId === null ? call : { ...call, isLastRun: lastBusIds.has(call.vehicleId) };
}

function toStandingCall(vehicleId: string, named: StopCall | undefined, { lastBusIds, namedVehicleIds }: JongroVehicleStates): StopCall {
  const isLastRun = namedVehicleIds.has(vehicleId) ? lastBusIds.has(vehicleId) : null;
  return { ...STANDING_CALL, vehicleId, isLastRun, providerText: named?.providerText ?? null };
}

// TOPIS drops a bus standing at a station from that station's row.
export function toStationCalls(rowCalls: readonly StopCall[], stationIndex: number, states: JongroVehicleStates): StopCall[] {
  const standingIds = [...states.standingStationIndexById].filter(([, standingIndex]) => standingIndex === stationIndex).map(([vehicleId]) => vehicleId);
  const standing = standingIds.map((vehicleId) => toStandingCall(vehicleId, rowCalls.find((call) => call.vehicleId === vehicleId), states));
  const rest = rowCalls.filter(({ vehicleId }) => vehicleId === null || !standingIds.includes(vehicleId)).map((call) => withVehicleState(call, states));
  return [...standing, ...rest].slice(0, MAX_STATION_ARRIVALS);
}

export function toStationOperation(slots: readonly TimedArrival[]): Operation {
  if (slots.some(({ arrival }) => STATUS_BY_STATE[arrival.state] !== null)) return "running";
  return slots.length > 0 && slots.every(({ arrival }) => arrival.state === "ended") ? "ended" : "noData";
}

export function toNearestSlot(namedSlots: readonly TimedArrival[], sectOrd: number | null): TimedArrival | undefined {
  const inOrder = [...namedSlots].sort((a, b) => a.bus.staOrd - b.bus.staOrd);
  return inOrder.find(({ bus }) => sectOrd !== null && bus.staOrd === sectOrd + 1) ?? inOrder[0];
}

export function toOccupancy({ crowding, passengerCount }: Pick<RealtimeArrival, "crowding" | "passengerCount">): Vehicle["occupancy"] {
  return crowding === null ? null : { level: crowding, passengerCount };
}

// a plate comes padded with spaces, and a single space when there is none.
export function toPlateNumber(plainNo: string): string | null {
  return plainNo.trim() || null;
}

export function toLowFloor(busType: JongroBusType | undefined): boolean | null {
  if (busType === "lowFloor") return true;
  return busType === "general" ? false : null;
}

export function toOlderInstant(first: Date | null, second: Date | null): Date | null {
  if (first === null || second === null) return first ?? second;
  return first.getTime() <= second.getTime() ? first : second;
}
