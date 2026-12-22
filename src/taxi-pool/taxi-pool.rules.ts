import type { PlaceIds, TaxiPoolIssue } from "./taxi-pool.types";

export function toDuplicatePlaceIdIssues({ places }: PlaceIds): TaxiPoolIssue[] {
  const ids = places.map((place) => place.id);
  return ids.flatMap((id, position) => (ids.indexOf(id) !== position ? [{ path: ["places", position, "id"], message: `duplicate place id "${id}"` }] : []));
}
