import crypto from "crypto";
import { JONGRO_ROUTES } from "../bus.constants";
import type { IndexedPole, IndexedStop } from "../stop-index/bus-stop-index.types";
import { JONGRO_POLE_CAMPUS } from "./bus-stop-list.constants";
import type { StopCampus } from "./bus-stop-list.types";
import type { BusStopList } from "./bus-stop-list.wire";

/** WHY: a catalog stop's own campus, else HSSC for a stop standing at a Jongno pole, else none until a push sets one. */
export function toStopCampus({ localStop, poles }: Pick<IndexedStop, "localStop" | "poles">): StopCampus | null {
  return localStop?.campus ?? (poles.length > 0 ? JONGRO_POLE_CAMPUS : null);
}

// WHY: only the Jongno routes serve the HSSC campus; a regional route's pole (7800's Sadang ones) files its stop under none.
export function toCampusPoles({ poles, routes }: Pick<IndexedStop, "poles" | "routes">): IndexedPole[] {
  return routes.some((route) => route.kind === "jongro" && JONGRO_ROUTES.some(({ id }) => id === route.groupId)) ? poles : [];
}

// WHY: the body derives from the stops' revision, each stations version and each path version, so its hash moves with them.
export function toStopListEtag(stopList: BusStopList): string {
  return `"stops-${crypto.createHash("md5").update(JSON.stringify(stopList)).digest("hex")}"`;
}

export function toShuttleServiceIds(stops: ReadonlyArray<Pick<IndexedStop, "routes">>): string[] {
  return [...new Set(stops.flatMap(({ routes }) => routes.flatMap((route) => (route.kind === "shuttle" ? [route.serviceId] : []))))];
}

// WHY: a stop with no route left is not one a served route stops at, which is what the list holds (ADR 0015, D9).
export function withoutEndedServices<T extends Pick<IndexedStop, "routes">>(stops: readonly T[], endedServiceIds: ReadonlySet<string>): T[] {
  return stops.flatMap((stop) => {
    const routes = stop.routes.filter((route) => route.kind !== "shuttle" || !endedServiceIds.has(route.serviceId));
    return routes.length === 0 ? [] : [{ ...stop, routes }];
  });
}
