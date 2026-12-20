import { busGroupVisibility } from "./bus-config.schema";
import type { BusGroupVisibility, GroupStops } from "./bus-config.types";

export function dateRange(from: string, until: string, fromTime?: string): BusGroupVisibility {
  const visibility: BusGroupVisibility =
    fromTime === undefined ? { type: "dateRange", from, until } : { type: "dateRange", from, fromTime, until };
  busGroupVisibility.parse(visibility);
  return visibility;
}

export const FASTTRACK_VISIBILITY = dateRange("2026-03-01", "2026-03-07");

export const COMMUTE_VISIBILITY = dateRange("2026-10-12", "2026-12-18", "11:55");

export const HAS_STOP_MAPS_BY_GROUP = { campus: true, commute: false } as const satisfies Record<keyof GroupStops, boolean>;
