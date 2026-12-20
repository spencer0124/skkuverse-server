import { toKstInstant } from "../../../shared/kst-date.util";
import type { JongroBusPositionDoc } from "../../cache/bus-cache.document";
import { KST_TIME_ZONE } from "../../../shared/time-zone.constants";
import type { IncomingHttpHeaders } from "http";
import type { CachedBusFields, DeprecatedCaller, JongroBusTracking } from "./bus-realtime-group.types";
import type { RealtimeBus, TrackedStatus } from "./bus-realtime-group.wire";

function toLegacyBusFields(bus: CachedBusFields) {
  return {
    stationIndex: parseInt(bus.sequence, 10) - 1,
    carNumber: bus.carNumber,
    estimatedTime: bus.estimatedTime,
    ...(bus.latitude != null && { latitude: bus.latitude }),
    ...(bus.longitude != null && { longitude: bus.longitude }),
  };
}

export function toRealtimeBuses(buses: readonly CachedBusFields[] | undefined): RealtimeBus[] {
  return (buses ?? []).map(toEstimatedBus);
}

function toEstimatedBus(bus: CachedBusFields): RealtimeBus {
  return { ...toLegacyBusFields(bus), kind: "estimated" };
}

function toTracked({ status, vehicleId, observedAt, crowding, isLastBus, progress, segmentMeters, nextStopInSec, trajectory }: JongroBusTracking): TrackedStatus {
  const common = { vehicleId, observedAt, crowding, isLastBus };
  if (status === "waiting") return { status, ...common };
  const knots = trajectory.map(({ atMs, s }) => ({ at: toKstInstant(atMs), s }));
  return status === "running" ? { status, ...common, progress, segmentMeters, nextStopInSec, trajectory: knots } : { status, ...common, trajectory: knots };
}

export function toTrackedBus(position: JongroBusPositionDoc, tracking: JongroBusTracking): RealtimeBus {
  return { ...toLegacyBusFields(position), kind: "tracked", tracked: toTracked(tracking) };
}

export function toClockTime(now: Date): string {
  return now.toLocaleTimeString("en-US", {
    timeZone: KST_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

const singleHeader = (value: string | string[] | undefined): string | null => (typeof value === "string" ? value : null);

export function toDeprecatedCaller(headers: IncomingHttpHeaders): DeprecatedCaller {
  return { appVersion: singleHeader(headers["x-app-version"]), platform: singleHeader(headers["x-platform"]) };
}
