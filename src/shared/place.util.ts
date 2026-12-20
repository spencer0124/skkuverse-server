import type { LinkAction } from "./link-action.wire";
import type { Place } from "./place.wire";

const MAP_PLACE_ROUTE = "/map?place=";

// WHY: a stop area has no link of its own; it opens as its representative stop, which its caller passes as a bus_stop.
export function toPlaceAction(kind: Place["kind"], id: string | null): LinkAction | null {
  if (kind === "bus_stop_area" || kind === "point" || id === null) return null;
  return { actionType: "route", actionValue: `${MAP_PLACE_ROUTE}${kind}:${encodeURIComponent(id)}` };
}
