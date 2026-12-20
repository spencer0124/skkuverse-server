import type { Call } from "../../shared/call.wire";
import type { StoredTrainArrival } from "../subway.document";
import { SUBWAY_STATIONS } from "../subway.constants";
import type { LocalizedName, PlatformDirection, SubwayRegistry, SubwayStation } from "../subway.types";

export function findSubwayStation(slug: string, registry: SubwayRegistry): SubwayStation | null {
  return registry.stations.find((station) => station.id === slug) ?? null;
}

export function findPlatformName(platformId: string, registry: SubwayRegistry): LocalizedName | null {
  const servedAt = SUBWAY_STATIONS.find((station) => station.platforms.some((platform) => platform.id === platformId));
  return registry.neighbors[platformId]?.name ?? servedAt?.name ?? null;
}

export function toCallStopsAway(direction: PlatformDirection, platformId: string, train: Pick<StoredTrainArrival, "position" | "passedPlatformIds">): number | null {
  const { position } = train;
  const passed = new Set(train.passedPlatformIds ?? []);
  if (!position) return null;
  if (position.stationId === platformId) return position.state === "approaching" ? 1 : 0;
  const upstreamIndex = direction.upstreamPlatformIds.indexOf(position.stationId);
  if (upstreamIndex === -1) return null;
  const stopsBefore = direction.upstreamPlatformIds.slice(0, upstreamIndex).filter((id) => !passed.has(id)).length;
  return stopsBefore + (position.state === "approaching" && !passed.has(position.stationId) ? 1 : 0) + 1;
}

export function toCallStatus(direction: PlatformDirection, platformId: string, train: Pick<StoredTrainArrival, "position" | "source">): Call["status"] {
  const { position, source } = train;
  if (!position) return source === "scheduled" ? "scheduled" : "unknown";
  if (position.stationId === platformId) return position.state === "departed" ? "unknown" : "arriving";
  return direction.upstreamPlatformIds.includes(position.stationId) ? "enRoute" : "unknown";
}
