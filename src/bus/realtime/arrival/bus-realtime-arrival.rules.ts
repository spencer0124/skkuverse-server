import type { JongroArrivalBus } from "../../cache/bus-cache.document";
import { toCarNumber } from "../bus-realtime.mapper";
import type { RealtimeArrival } from "../group/bus-realtime-group.wire";
import {
  ARRIVAL_STATE_PHRASES,
  BRACKET_TOKEN_PATTERN,
  CONGESTION_CODE_TYPE,
  CROWDING_BY_CONGESTION_CODE,
  LAST_BUS_WORD,
  NORMAL_CROWDING_SEAT_RATIO,
  NO_VEHICLE_ID,
  PASSENGER_COUNT_TYPE,
  TIMED_TEXT_PATTERN,
} from "./bus-realtime-arrival.constants";
import type { ArrivalState, Crowding, RouteArrivalFacts, TimedText } from "./bus-realtime-arrival.types";

function toTimedText(arrmsg: string): TimedText | null {
  const match = TIMED_TEXT_PATTERN.exec(arrmsg.replace(BRACKET_TOKEN_PATTERN, " "));
  if (!match) return null;
  const [, minutes, secondsAfterMinutes, secondsAlone] = match;
  return { minutes: Number(minutes ?? 0), seconds: Number(secondsAfterMinutes ?? secondsAlone ?? 0) };
}

export function toArrivalState(arrmsg: string): ArrivalState {
  const text = arrmsg.trim();
  const phrased = ARRIVAL_STATE_PHRASES.find(([, phrases]) => phrases.some((phrase) => text.includes(phrase)));
  if (phrased) return phrased[0];
  return toTimedText(text) ? "running" : "unknown";
}

export function isLastBus(bus: JongroArrivalBus): boolean {
  return bus.isLast || bus.arrmsg.includes(LAST_BUS_WORD);
}

function hasVehicle(bus: JongroArrivalBus): boolean {
  const vehId = bus.vehId.trim();
  return vehId !== "" && vehId !== NO_VEHICLE_ID;
}

function toWholeMinutes(seconds: number): number {
  return Math.max(1, Math.round(seconds / 60));
}

export function toTravelSeconds(bus: JongroArrivalBus): number | null {
  if (bus.traTime > 0) return bus.traTime;
  const timed = toTimedText(bus.arrmsg);
  return timed ? timed.minutes * 60 + timed.seconds : null;
}

export function toMinutes(bus: JongroArrivalBus): number | null {
  const seconds = toArrivalState(bus.arrmsg) === "running" ? toTravelSeconds(bus) : null;
  return seconds === null ? null : toWholeMinutes(seconds);
}

export function toStopsAway(bus: JongroArrivalBus): number | null {
  return hasVehicle(bus) ? bus.staOrd - bus.sectOrd : null;
}

export function toArrivalCarNumber(bus: JongroArrivalBus): string | null {
  return hasVehicle(bus) ? toCarNumber(bus.plainNo) : null;
}

export function toCrowding(rerideDiv: number | null, rerideNum: number | null, seatCount: number | null): Crowding | null {
  if (rerideNum === null) return null;
  if (rerideDiv === CONGESTION_CODE_TYPE) return CROWDING_BY_CONGESTION_CODE[rerideNum] ?? null;
  if (rerideDiv !== PASSENGER_COUNT_TYPE || seatCount === null) return null;
  if (rerideNum <= seatCount) return "relaxed";
  return rerideNum <= seatCount * NORMAL_CROWDING_SEAT_RATIO ? "normal" : "crowded";
}

export function toPassengerCount(bus: JongroArrivalBus): number | null {
  return bus.rerideDiv === PASSENGER_COUNT_TYPE ? bus.rerideNum : null;
}

export function toRealtimeArrival(bus: JongroArrivalBus, seatCount: number | null): RealtimeArrival {
  return {
    minutes: toMinutes(bus),
    stopsAway: toStopsAway(bus),
    state: toArrivalState(bus.arrmsg),
    isLastBus: isLastBus(bus),
    carNumber: toArrivalCarNumber(bus),
    crowding: toCrowding(bus.rerideDiv, bus.rerideNum, seatCount),
    passengerCount: toPassengerCount(bus),
    message: bus.arrmsg,
  };
}

// staOrd − sectOrd also counts the stations between that the bus passes without stopping (7800's toll gate
// (staOrd 31) reads `[5번째 전]` for a bus with two stops between).
export function toStoppingStopsAway(bus: JongroArrivalBus, passThroughOrds: ReadonlySet<number>): number | null {
  const stopsAway = toStopsAway(bus);
  if (stopsAway === null) return null;
  return stopsAway - [...passThroughOrds].filter((ord) => ord >= bus.sectOrd && ord < bus.staOrd).length;
}

// TOPIS sends 7800's buses as type 2 with 0 aboard.
export function toRouteArrival(bus: JongroArrivalBus, { seatCount, capabilities, passThroughOrds }: RouteArrivalFacts): RealtimeArrival {
  const arrival = { ...toRealtimeArrival(bus, seatCount), stopsAway: toStoppingStopsAway(bus, passThroughOrds) };
  return capabilities.occupancy ? arrival : { ...arrival, crowding: null, passengerCount: null };
}
