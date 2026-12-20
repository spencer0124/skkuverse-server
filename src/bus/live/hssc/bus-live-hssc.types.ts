import type { HsscBusAnchor, HsscEta, HsscStationTime } from "../../realtime/hssc-eta/bus-realtime-hssc-eta.types";

export interface HsscLiveStation {
  stationIndex: number;
  stopId: string;
  etas: HsscEta[];
}

export interface HsscLiveBus {
  anchor: HsscBusAnchor;
  stationIndex: number;
  isAtStopPosition: boolean;
  isLayingOver: boolean;
  departsAt: Date | null;
  lapTimes: HsscStationTime[];
}

export interface HsscLiveReading {
  stations: HsscLiveStation[];
  buses: HsscLiveBus[];
  checkedAt: Date | null;
}
