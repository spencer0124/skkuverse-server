import { parseKstStamp, parseKstStampLeniently } from "../../../shared/kst-date.util";
import { HSSC_POSITION_COUNT } from "../../bus.constants";
import type { HsscAnchorRow, HsscApiBus, HsscBusDoc } from "../../cache/bus-cache.document";
import {
  HSSC_API_DATE_FORMAT,
  HSSC_EVENT_DATE_FORMAT,
  LIVE_STALE_MINUTES_AT_TURNAROUND,
  MAX_BACKWARD_POSITIONS,
  STALE_MINUTES,
  STALE_MINUTES_AT_TURNAROUND,
  TURNAROUND_STATION_NAME,
} from "./bus-realtime-hssc.constants";
import type { HsscFeedEventTiming, HsscStopEvent } from "./bus-realtime-hssc.types";

const SEQ_PATTERN = /^\d+$/;
const MINUTE_MS = 60_000;

export function toLinearSequence(seq: number): number {
  return seq >= 5 ? seq - 4 : seq + 7;
}

export function toFirstSeenAt(item: HsscApiBus, previous: readonly HsscBusDoc[]): Date {
  const seen = previous.find((bus) => bus.line_no === item.line_no && bus.stop_no === item.stop_no);
  if (seen && seen.eventDate) return parseKstStampLeniently(seen.eventDate, HSSC_EVENT_DATE_FORMAT);
  return parseKstStampLeniently(item.get_date, HSSC_API_DATE_FORMAT);
}

export function toDwellSeconds(firstSeenAt: Date, now: Date): number {
  return Math.round(Math.abs((now.getTime() - firstSeenAt.getTime()) / 1000));
}

type FreshnessFields = Pick<HsscBusDoc, "stationName" | "eventDate">;

export function isFresh(bus: FreshnessFields, now: Date): boolean {
  return isFreshWithin(bus, now, STALE_MINUTES_AT_TURNAROUND);
}

export function isLiveFresh(bus: FreshnessFields, now: Date): boolean {
  return isFreshWithin(bus, now, LIVE_STALE_MINUTES_AT_TURNAROUND);
}

function isFreshWithin(bus: FreshnessFields, now: Date, staleMinutesAtTurnaround: number): boolean {
  const staleMinutes = bus.stationName === TURNAROUND_STATION_NAME ? staleMinutesAtTurnaround : STALE_MINUTES;
  const firstSeenAt = parseKstStampLeniently(bus.eventDate, HSSC_EVENT_DATE_FORMAT);
  // Not `>=`: a stamp that cannot be read compares false both ways, and its bus stays fresh.
  return !(firstSeenAt.getTime() < now.getTime() - staleMinutes * MINUTE_MS);
}

export function toFeedEventKey(item: HsscApiBus): string {
  return [item.line_no, item.seq, item.get_date, item.inout].join("|");
}

export function toFeedEventTiming(item: Pick<HsscApiBus, "seq" | "get_date">): HsscFeedEventTiming | null {
  const getDate = parseKstStamp(item.get_date, HSSC_API_DATE_FORMAT);
  if (!SEQ_PATTERN.test(item.seq) || getDate === null) return null;
  return { seq: parseInt(item.seq, 10), getDate };
}

export function toHsscStopEvent(bus: HsscBusDoc): HsscStopEvent | null {
  const row = bus.anchorRow ?? bus;
  const timing = toFeedEventTiming(row);
  const firstSeenAt = parseKstStamp(row.eventDate, HSSC_EVENT_DATE_FORMAT);
  if (!timing || firstSeenAt === null) return null;
  return { vehicleId: bus.line_no, seq: timing.seq, inout: row.inout, eventAt: timing.getDate, firstSeenAt };
}

function isBackwardInLap(from: HsscAnchorRow, to: HsscAnchorRow): boolean {
  const backward = (toLinearSequence(parseInt(from.seq, 10)) - toLinearSequence(parseInt(to.seq, 10)) + HSSC_POSITION_COUNT) % HSSC_POSITION_COUNT;
  return to.stationName !== TURNAROUND_STATION_NAME && backward >= 1 && backward <= MAX_BACKWARD_POSITIONS;
}

export function toHeldAnchorRow(bus: HsscBusDoc, previous: readonly HsscBusDoc[], now: Date): HsscAnchorRow | null {
  const seen = previous.find((previousBus) => previousBus.line_no === bus.line_no);
  if (!seen) return null;
  const { seq, inout, get_date, stationName, eventDate } = seen.anchorRow ?? seen;
  const held = { seq, inout, get_date, stationName, eventDate };
  return isLiveFresh(held, now) && isBackwardInLap(held, bus) ? held : null;
}

export function isUnparsedFeed(items: readonly HsscApiBus[]): boolean {
  return items.length > 0 && items.every((item) => toFeedEventTiming(item) === null);
}
