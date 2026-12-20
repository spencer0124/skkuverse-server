export interface RegistryStation {
  topisId: string;
  arsId: string;
  stationName: string;
  sequence: number;
}

export interface StationServiceHours {
  sequence: number;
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
