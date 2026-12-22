export interface TaxiPoolIssue {
  path: Array<string | number>;
  message: string;
}

export interface PlaceIds {
  places: ReadonlyArray<{ id: string }>;
}
