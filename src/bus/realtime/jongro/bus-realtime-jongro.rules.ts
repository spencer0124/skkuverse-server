import { withKstOffset } from "../../../shared/kst-offset.util";
import type { BusCacheKey, JongroArrivalDoc, JongroBusType } from "../../cache/bus-cache.document";
import { BUS_TYPE_BY_CODE, DWELL_RESET_MINUTES, MAX_STATIONARY_MOVE_METERS } from "./bus-realtime-jongro.constants";
import type { JongroBusDwell, JongroBusSighting, JongroVehicleObservation } from "./bus-realtime-jongro.types";

const ORIGIN_SECT_ORD = 1;

export function toArrivalsKey(code: string): BusCacheKey & `jongro_stations_${string}` {
  return `jongro_stations_${code}`;
}

export function toPositionsKey(code: string): BusCacheKey & `jongro_locations_${string}` {
  return `jongro_locations_${code}`;
}

export function isUsableHeaderCd(headerCd: string | undefined): boolean {
  return !headerCd || headerCd === "0" || isNoResultHeaderCd(headerCd);
}

export function isNoResultHeaderCd(headerCd: string | undefined): boolean {
  return headerCd === "4";
}

export function toTopisInteger(text: string | null | undefined): number | null {
  const trimmed = text?.trim() ?? "";
  return /^-?\d+$/.test(trimmed) ? Number(trimmed) : null;
}

export function toBusType(text: string | null | undefined): JongroBusType | null {
  return BUS_TYPE_BY_CODE.get(text?.trim() ?? "") ?? null;
}

export function toDwell(firstSeenAt: string | undefined, now: Date): JongroBusDwell {
  const minutesHeld = firstSeenAt ? (now.getTime() - new Date(firstSeenAt).getTime()) / 1000 / 60 : 0;
  if (!firstSeenAt || minutesHeld > DWELL_RESET_MINUTES) return { firstSeenAt: now.toISOString(), dwellSeconds: 0 };
  return { firstSeenAt, dwellSeconds: Math.round((now.getTime() - new Date(firstSeenAt).getTime()) / 1000) };
}

export function toTopisDecimal(text: string | null | undefined): number | null {
  const trimmed = text?.trim() ?? "";
  return /^\d+(?:\.\d+)?$/.test(trimmed) ? Number(trimmed) : null;
}

export function toObservedAt(dataTm: string | null | undefined): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(dataTm?.trim() ?? "");
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return withKstOffset(`${year}-${month}-${day}T${hour}:${minute}:${second}`);
}

export function toServiceHours(row: { term?: string; firstTm?: string; lastTm?: string }): Pick<JongroArrivalDoc, "term" | "firstTm" | "lastTm"> {
  const term = toTopisInteger(row.term);
  const firstTm = toObservedAt(row.firstTm);
  const lastTm = toObservedAt(row.lastTm);
  return { ...(term !== null && term > 0 && { term }), ...(firstTm !== null && { firstTm }), ...(lastTm !== null && { lastTm }) };
}

export function isStationary(
  previous: JongroVehicleObservation | undefined,
  current: Omit<JongroVehicleObservation, "isStationary">,
): boolean {
  if (!previous || previous.sectOrd !== current.sectOrd) return false;
  if (Date.parse(current.observedAt) <= Date.parse(previous.observedAt)) return previous.isStationary;
  return toMovedMeters(previous, current) < MAX_STATIONARY_MOVE_METERS;
}

export function isIdlingAtOrigin(
  previous: JongroVehicleObservation | undefined,
  current: Pick<JongroBusSighting, "sectOrd" | "sectDist" | "isAtStop" | "lastStTm">,
): boolean {
  if (!isAtOrigin(current)) return false;
  if (!previous) return !current.isAtStop;
  return previous.sectOrd === current.sectOrd && toMovedMeters(previous, current) < MAX_STATIONARY_MOVE_METERS;
}

function isAtOrigin({ sectOrd, lastStTm: secondsToTerminal }: Pick<JongroBusSighting, "sectOrd" | "lastStTm">): boolean {
  return sectOrd === ORIGIN_SECT_ORD && secondsToTerminal === 0;
}

export function toAtStopSince(
  previous: JongroVehicleObservation | undefined,
  current: Pick<JongroBusSighting, "sectOrd" | "isAtStop" | "observedAt">,
): string | undefined {
  if (!current.isAtStop) return undefined;
  return previous?.sectOrd === current.sectOrd && previous.atStopSince ? previous.atStopSince : current.observedAt;
}

function toMovedMeters(previous: Pick<JongroVehicleObservation, "sectDist">, current: Pick<JongroVehicleObservation, "sectDist">): number {
  return Math.round(Math.abs(current.sectDist - previous.sectDist) * 1000);
}
