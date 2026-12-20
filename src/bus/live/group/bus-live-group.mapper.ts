import type { StationDirection } from "../../config/bus-config.types";
import type { LiveGroup } from "../bus-live.wire";

export function withHeadsigns(group: LiveGroup, directions: ReadonlyArray<StationDirection | null>): LiveGroup {
  return {
    ...group,
    stations: group.stations.map((station) => {
      const headsign = directions[station.stationIndex]?.label ?? null;
      return { ...station, arrivals: station.arrivals.map((arrival) => ({ ...arrival, headsign })) };
    }),
  };
}
