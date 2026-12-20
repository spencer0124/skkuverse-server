export interface HsscApiBus {
  line_no: string;
  inout: string;
  stop_no: string;
  seq: string;
  stop_name: string;
  /** Korean-locale local time, its AM/PM marker in Korean. */
  get_date: string;
}

export interface HsscBusDoc extends HsscApiBus {
  sequence: string;
  stationName: string;
  carNumber: string;
  eventDate: string;
  estimatedTime: number;
  isLastBus: boolean;
  anchorRow?: HsscAnchorRow;
}

export type HsscAnchorRow = Pick<HsscBusDoc, "seq" | "inout" | "get_date" | "stationName" | "eventDate">;

export type JongroBusType = "general" | "lowFloor" | "articulated";

export interface JongroArrivalBus {
  /** Seconds to the stop, although TOPIS's guide says minutes; 0 when it has none. */
  traTime: number;
  sectOrd: number;
  staOrd: number;
  arrmsg: string;
  isLast: boolean;
  plainNo: string;
  vehId: string;
  /** 2 makes rerideNum the on-board passenger count, 4 a congestion code. */
  rerideDiv: number | null;
  rerideNum: number | null;
  busType?: JongroBusType;
}

export interface JongroArrivalDoc {
  stationId: string;
  sequence: string;
  stationName: string;
  carNumber: string;
  eventDate: string;
  stationNumber: string;
  eta: string;
  buses: JongroArrivalBus[];
  term?: number;
  /** The station's first and last run of the service day at +09:00; a last run after midnight is the next day's. */
  firstTm?: string;
  lastTm?: string;
}

export interface JongroBusPositionDoc {
  sequence: string;
  stationName: string;
  carNumber: string;
  /** The full plate as TOPIS sent it, padded with spaces. */
  plainNo: string;
  eventDate: string;
  estimatedTime: number;
  stationId: string;
  latitude: string;
  longitude: string;
  recordTime: string;
  vehicleId: string;
  sectDist: number;
  fullSectDist: number;
  isAtStop: boolean;
  observedAt: string;
  isStationary: boolean;
  atStopSince?: string;
  busType?: JongroBusType;
}

export interface BusCacheValueByKey {
  hssc: HsscBusDoc[];
  [key: `jongro_stations_${string}`]: JongroArrivalDoc[];
  [key: `jongro_locations_${string}`]: JongroBusPositionDoc[];
}

export type BusCacheKey = keyof BusCacheValueByKey & string;

export interface BusCacheDocument {
  _id: string;
  data: BusCacheValueByKey[BusCacheKey];
  _updatedAt: Date;
}

export interface BusCacheEntry<K extends BusCacheKey> {
  value: BusCacheValueByKey[K];
  updatedAt: Date;
}
