export interface RegistryStation {
  topisId: string;
  arsId: string;
  stationName: string;
  sequence: number;
}

export interface StationServiceHours {
  sequence: number;
  /** At +09:00, dated by TOPIS's own service day, so only the time of day is read. */
  firstTm: string;
  lastTm: string;
}

export interface JongroRouteDocument {
  _id: string;
  stations: RegistryStation[];
  turnaroundTopisId: string;
  stationsVersion: string;
  syncedAt: Date;
  serviceHours?: StationServiceHours[];
}
