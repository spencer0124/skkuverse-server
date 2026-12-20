export interface HsscSegment {
  dwellSeconds: number | null;
  travelSeconds: number;
}

export interface HsscBusAnchor {
  vehicleId: string;
  seq: number;
  isDeparted: boolean;
  since: Date;
  observedAt: Date;
}

interface HsscEtaCommon {
  vehicleId: string;
  stopsAway: number;
  observedAt: Date;
}

export type HsscEta =
  | (HsscEtaCommon & { status: "enRoute"; arrivesAt: Date })
  | (HsscEtaCommon & { status: "arriving"; departsAt: Date })
  | (HsscEtaCommon & { status: "waitingToDepart" })
  | (HsscEtaCommon & { status: "unknown" });

export interface HsscLapTime {
  seq: number;
  arrivesAt: Date;
  departsAt: Date | null;
}

export type HsscStationTime = Omit<HsscLapTime, "seq"> & { stationIndex: number };
