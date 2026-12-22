export interface TaxiPoolIssue {
  path: Array<string | number>;
  message: string;
}

export interface DepartureSpotIds {
  departureSpots: ReadonlyArray<{ id: string }>;
}
