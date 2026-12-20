import type { JongroBusType } from "../../cache/bus-cache.document";

export const DWELL_RESET_MINUTES = 10;

export const MAX_STATIONARY_MOVE_METERS = 10;

// getBusPosByRtid's busType and getArrInfoByRouteAll's busType1/busType2 per vehicle (data.go.kr 15000314).
export const BUS_TYPE_BY_CODE: ReadonlyMap<string, JongroBusType> = new Map([
  ["0", "general"],
  ["1", "lowFloor"],
  ["2", "articulated"],
]);

export const MAX_ARRMSG_LENGTH = 64;
