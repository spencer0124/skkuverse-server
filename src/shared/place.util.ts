import type { LinkAction } from "./link-action.wire";
import type { Place } from "./place.wire";

const MAP_PLACE_ROUTE = "/map?place=";

export function toPlaceAction(kind: Place["kind"], id: string | null): LinkAction | null {
  if (kind === "bus_stop_area" || kind === "point" || id === null) return null;
  return { actionType: "route", actionValue: `${MAP_PLACE_ROUTE}${kind}:${encodeURIComponent(id)}` };
}
