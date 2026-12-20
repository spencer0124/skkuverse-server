import { HSSC_POSITION_COUNT } from "../../bus.constants";
import { isHsscPassThrough } from "../../bus.rules";
import { DEPARTURE_INOUTS, MAX_OVERDUE_SECONDS, SEGMENTS_BY_SEQ, TURNAROUND_SEQ } from "./bus-realtime-hssc-eta.constants";
import type { HsscBusAnchor, HsscEta, HsscLapTime, HsscSegment } from "./bus-realtime-hssc-eta.types";

const SECOND_MS = 1000;

export function isDepartureEvent(inout: string): boolean {
  return DEPARTURE_INOUTS.includes(inout);
}

export function isConfirmedDeparture(seq: number, inout: string): boolean {
  return seq !== TURNAROUND_SEQ && isDepartureEvent(inout);
}

export function isHsscStop(seq: number): boolean {
  return Number.isInteger(seq) && seq >= 0 && seq < HSSC_POSITION_COUNT && !isHsscPassThrough(toStationIndex(seq));
}

export function toStationIndex(seq: number): number {
  return (seq - TURNAROUND_SEQ + HSSC_POSITION_COUNT) % HSSC_POSITION_COUNT;
}

export function toSeq(stationIndex: number): number {
  return (stationIndex + TURNAROUND_SEQ) % HSSC_POSITION_COUNT;
}

function segmentOf(seq: number): HsscSegment {
  const segment = SEGMENTS_BY_SEQ[seq];
  if (!segment) throw new Error(`bus: HSSC seq ${seq} is outside the loop`);
  return segment;
}

function dwellSecondsOf(seq: number): number {
  const { dwellSeconds } = segmentOf(seq);
  if (dwellSeconds === null) throw new Error(`bus: HSSC seq ${seq} is the turnaround, whose layover is never estimated`);
  return dwellSeconds;
}

export function toStopsAway(anchor: HsscBusAnchor, targetSeq: number): number {
  const ahead = (toStationIndex(targetSeq) - toStationIndex(anchor.seq) + HSSC_POSITION_COUNT) % HSSC_POSITION_COUNT;
  if (ahead === 0 && !anchor.isDeparted) return 0;
  const passedSeqs = Array.from({ length: (ahead || HSSC_POSITION_COUNT) - 1 }, (_, i) => (anchor.seq + i + 1) % HSSC_POSITION_COUNT);
  return passedSeqs.filter(isHsscStop).length + 1;
}

function isStalled(anchor: HsscBusAnchor, now: Date): boolean {
  if (!anchor.isDeparted) return false;
  const overdueMs = now.getTime() - anchor.since.getTime() - segmentOf(anchor.seq).travelSeconds * SECOND_MS;
  return overdueMs > MAX_OVERDUE_SECONDS * SECOND_MS;
}

export function isLayingOver(anchor: HsscBusAnchor): boolean {
  return anchor.seq === TURNAROUND_SEQ && !anchor.isDeparted;
}

function isBehindLayover(anchor: HsscBusAnchor, targetSeq: number): boolean {
  if (isLayingOver(anchor)) return true;
  if (targetSeq === TURNAROUND_SEQ) return false;
  const [busLap, targetLap] = [toStationIndex(anchor.seq), toStationIndex(targetSeq)];
  return busLap > targetLap || (busLap === targetLap && anchor.isDeparted);
}

function toRestOfDwellMs(anchor: HsscBusAnchor, nowMs: number): number {
  const elapsedMs = Math.max(0, nowMs - anchor.since.getTime());
  return Math.max(dwellSecondsOf(anchor.seq) * SECOND_MS - elapsedMs, 0);
}

function toFirstLegMs(anchor: HsscBusAnchor, nowMs: number): number {
  const travelMs = segmentOf(anchor.seq).travelSeconds * SECOND_MS;
  if (!anchor.isDeparted) return toRestOfDwellMs(anchor, nowMs) + travelMs;
  return Math.max(travelMs - Math.max(0, nowMs - anchor.since.getTime()), 0);
}

export function toLapTimes(anchor: HsscBusAnchor, now: Date): HsscLapTime[] {
  if (isLayingOver(anchor) || isStalled(anchor, now)) return [];
  const times: HsscLapTime[] = [];
  let atMs = now.getTime() + toFirstLegMs(anchor, now.getTime());
  for (let lap = toStationIndex(anchor.seq) + 1; lap <= HSSC_POSITION_COUNT; lap++) {
    const seq = toSeq(lap);
    const departsAtMs = seq === TURNAROUND_SEQ ? null : atMs + dwellSecondsOf(seq) * SECOND_MS;
    times.push({ seq, arrivesAt: new Date(atMs), departsAt: departsAtMs === null ? null : new Date(departsAtMs) });
    if (departsAtMs !== null) atMs = departsAtMs + segmentOf(seq).travelSeconds * SECOND_MS;
  }
  return times;
}

function toArrivesAt(anchor: HsscBusAnchor, targetSeq: number, now: Date): Date {
  const time = toLapTimes(anchor, now).find(({ seq }) => seq === targetSeq);
  if (!time) throw new Error(`bus: HSSC seq ${targetSeq} is not ahead of the bus in its lap`);
  return time.arrivesAt;
}

export function toHsscEta(anchor: HsscBusAnchor, targetSeq: number, now: Date): HsscEta {
  const common = { vehicleId: anchor.vehicleId, stopsAway: toStopsAway(anchor, targetSeq), observedAt: anchor.observedAt };
  if (isStalled(anchor, now)) return { status: "unknown", ...common };
  if (isBehindLayover(anchor, targetSeq)) return { status: "waitingToDepart", ...common };
  if (anchor.seq === targetSeq && !anchor.isDeparted) {
    return { status: "arriving", ...common, departsAt: new Date(now.getTime() + toRestOfDwellMs(anchor, now.getTime())) };
  }
  return { status: "enRoute", ...common, arrivesAt: toArrivesAt(anchor, targetSeq, now) };
}

function toRank(eta: HsscEta): [number, number] {
  if (eta.status === "arriving" || (eta.status === "waitingToDepart" && eta.stopsAway === 0)) return [0, 0];
  if (eta.status === "enRoute") return [1, eta.arrivesAt.getTime()];
  return eta.status === "waitingToDepart" ? [2, eta.stopsAway] : [3, eta.stopsAway];
}

export function toStopEtas(anchors: readonly HsscBusAnchor[], targetSeq: number, now: Date): HsscEta[] {
  return anchors
    .map((anchor) => toHsscEta(anchor, targetSeq, now))
    .map((eta) => ({ eta, rank: toRank(eta) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1])
    .map(({ eta }) => eta);
}
