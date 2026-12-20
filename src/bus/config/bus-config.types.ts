import type { z } from "zod";
import type { SupportedLang } from "../../infra/types";
import type { JongroRouteAttributes, StopAliases, TransferLine } from "../bus.types";
import type { JongroStation, RegistryRoute } from "../registry/bus-registry.types";
import type { HsscLineStation } from "../stops/bus-stops.document";
import type { ResolvedStops } from "../stops/bus-stops.types";
import type { busGroupVisibility } from "./bus-config.schema";
import type { BusGroup } from "./bus-config.wire";

export type BusGroupVisibility = z.output<typeof busGroupVisibility>;

export type LineDirection = Extract<BusGroup["screen"], { directions: unknown }>["directions"][number];

export type StationDirection = Pick<LineDirection, "id" | "label">;

export type PlacedStation = { stationIndex: number; stationsVersion: string | null };

export interface LineDirections {
  directions: LineDirection[];
  directionIds: Array<string | null>;
}

export type AttributedJongroStation = JongroStation & { transferLines: TransferLine[]; stopId?: string | null };

export type AnyStation = HsscLineStation | AttributedJongroStation;

export interface AttributedJongroRoute {
  route: RegistryRoute;
  attributes: JongroRouteAttributes;
  directions: LineDirections;
}

export interface MappedStation {
  index: number;
  name: string;
  subtitle: string | null;
  stationNumber: string | null;
  directionId: string | null;
  isFirstStation: boolean;
  isLastStation: boolean;
  isRotationStation: boolean;
  isPassThrough: boolean;
  isAlightOnly: boolean;
  transferLines: AnyStation["transferLines"];
  stopId?: string;
}

export interface GroupStops {
  campus: ResolvedStops;
  commute: ResolvedStops;
}

export interface BusGroupSources {
  lang: SupportedLang;
  stops: GroupStops;
  hsscStations: readonly HsscLineStation[];
  aliases: StopAliases;
  jongroRoutes: ReadonlyArray<AttributedJongroRoute>;
  webviewOrigin: string;
}
