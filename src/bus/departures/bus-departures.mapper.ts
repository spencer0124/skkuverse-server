import type { LatLng } from "../../shared/lat-lng.types";
import { toPlaceAction } from "../../shared/place.util";
import type { Place } from "../../shared/place.wire";

export function toStopPlace({ id, name, coords }: { id: string; name: string; coords: LatLng }, hasPage: boolean): Place {
  return { kind: "bus_stop", id, name, coords, platformId: null, action: hasPage ? toPlaceAction("bus_stop", id) : null };
}
