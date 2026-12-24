import type { z } from "zod";
import type { BusScheduleDoc } from "../../src/bus/schedule/bus-schedule.document";
import type { JongroRouteDocument } from "../../src/bus/registry/bus-registry.document";
import type { RoutePath } from "../../src/bus/route-path/bus-route-path.types";
import type { BusStopsData } from "../../src/bus/stops/bus-stops.document";
import type { GamesFile } from "../../src/games/games.schema";
import type { RegistryFile } from "../../src/miniapps/miniapps.schema";
import type { SubwayStationCoordsData } from "../../src/subway/station-coords/subway-station-coords.types";
import type { Timetable } from "../../src/subway/timetable/subway-timetable.types";
import type { SubwayTopologyData } from "../../src/subway/topology/subway-topology.types";

export type IssuePath = ReadonlyArray<PropertyKey>;

export interface Issue {
  path: IssuePath;
  message: string;
  warning?: boolean;
}

export interface DatasetIssue extends Issue {
  dataset: string;
}

export interface Reference {
  dataset: string;
  id: string;
  path: IssuePath;
}

export interface IdSource {
  owner: string;
  has(id: string): boolean;
  ids(): string[];
}

/** What a check may read of the other datasets, parsed by their own schemas. */
export interface StoredDatasets {
  "bus-stops": BusStopsData;
  games: GamesFile;
  miniapps: RegistryFile;
  "subway-station-coords": SubwayStationCoordsData;
  "subway-timetables": Timetable[];
  "subway-topology": SubwayTopologyData;
}

export interface StoredCollections {
  buildings: Array<{ _id: unknown; location?: { coordinates?: [number, number] } }>;
  busSchedules: BusScheduleDoc[];
  jongroRoutes: JongroRouteDocument[];
  jongroRoutePaths: Array<RoutePath & { _id: string }>;
}

export interface CheckContext {
  storedOf<N extends keyof StoredDatasets>(dataset: N): StoredDatasets[N] | null;
  collectionOf<N extends keyof StoredCollections>(key: N): StoredCollections[N] | null;
}

export interface SplitDocuments<D> {
  served: D[];
  expired: Array<{ serviceId: string; patternId: string; effectiveUntil: string | undefined; message: string }>;
}

export interface CollectionSpec<D = never> {
  database: string;
  name: string;
  projection: Record<string, unknown>;
  keyOf(doc: D): string;
  splitExpired?(docs: D[], now: Date): SplitDocuments<D>;
}

interface EntryBase<T> {
  owner: string;
  issuesOf?(data: T, context: CheckContext): Issue[];
  referencesOf(data: T): Reference[];
  idsOf?(data: T): string[];
  reads?: ReadonlyArray<keyof StoredDatasets>;
  collections?: ReadonlyArray<keyof StoredCollections>;
  recheckTriggers?: readonly string[];
}

export interface PartsSpec<P> {
  schema: z.ZodType<P>;
  keyOf(part: P): string;
  summaryOf(part: P): unknown;
  changesOf?(stored: P, pushed: P): string[];
}

export interface DocumentEntry<T> extends EntryBase<T> {
  schema: z.ZodType<T>;
  parts?: undefined;
}

export interface PartedEntry<P> extends EntryBase<P[]> {
  schema?: undefined;
  parts: PartsSpec<P>;
}

// Each entry has its own data type, which the catalog erases.
export type DatasetEntry = DocumentEntry<any> | PartedEntry<any>;

export interface Catalog {
  collections: Record<string, CollectionSpec>;
  sources: Record<string, IdSource>;
  datasets: Record<string, DatasetEntry>;
}
