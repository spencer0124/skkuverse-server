import type { Operation } from "../bus.wire";
import type { RunList } from "../eta/smart/bus-eta-smart.types";

export const NEXT_RUN_COUNT = 3;

export const LEFT_OUT_LOG_INTERVAL_MS = 60_000;

export const STOP_ARRIVALS_CACHE_CONTROL = "no-store";

export const HEADSIGN_KEY_BY_ROUTE_TYPE: Readonly<Partial<Record<string, string>>> = {
  up: "busconfig.lineDirection.toCampus",
  down: "busconfig.lineDirection.fromCampus",
};

export const OPERATION_BY_SCHEDULE_STATUS: Readonly<Record<RunList["status"], Operation>> = {
  active: "running",
  suspended: "suspended",
  noData: "noData",
};
