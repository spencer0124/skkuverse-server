import type { DepartureSpotIds, TaxiPoolIssue } from "./taxi-pool.types";

export function toDuplicateDepartureSpotIdIssues({ departureSpots }: DepartureSpotIds): TaxiPoolIssue[] {
  const ids = departureSpots.map((spot) => spot.id);
  return ids.flatMap((id, position) => (ids.indexOf(id) !== position ? [{ path: ["departureSpots", position, "id"], message: `duplicate departure spot id "${id}"` }] : []));
}
