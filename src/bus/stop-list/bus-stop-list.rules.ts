import crypto from "crypto";
import { JONGRO_ROUTES } from "../bus.constants";
import type { IndexedPole, IndexedStop } from "../stop-index/bus-stop-index.types";
import { JONGRO_POLE_CAMPUS } from "./bus-stop-list.constants";
import type { StopCampus } from "./bus-stop-list.types";
import type { BusStopList } from "./bus-stop-list.wire";

export function toStopCampus({ localStop, poles }: Pick<IndexedStop, "localStop" | "poles">): StopCampus | null {
  return localStop?.campus ?? (poles.length > 0 ? JONGRO_POLE_CAMPUS : null);
}

export function toCampusPoles({ poles, routes }: Pick<IndexedStop, "poles" | "routes">): IndexedPole[] {
  return routes.some((route) => route.kind === "jongro" && JONGRO_ROUTES.some(({ id }) => id === route.groupId)) ? poles : [];
}

export function toStopListEtag(stopList: BusStopList): string {
  return `"stops-${crypto.createHash("md5").update(JSON.stringify(stopList)).digest("hex")}"`;
}

export function toShuttleServiceIds(stops: ReadonlyArray<Pick<IndexedStop, "routes">>): string[] {
  return [...new Set(stops.flatMap(({ routes }) => routes.flatMap((route) => (route.kind === "shuttle" ? [route.serviceId] : []))))];
}

export function withoutEndedServices<T extends Pick<IndexedStop, "routes">>(stops: readonly T[], endedServiceIds: ReadonlySet<string>): T[] {
  return stops.flatMap((stop) => {
    const routes = stop.routes.filter((route) => route.kind !== "shuttle" || !endedServiceIds.has(route.serviceId));
    return routes.length === 0 ? [] : [{ ...stop, routes }];
  });
}
