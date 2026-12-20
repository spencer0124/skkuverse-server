import type { PlatformDirection, SubwayDirection, SubwayNeighbor, SubwayRegistry } from "../subway.types";

export interface SubwayTopologyData {
  platforms: Record<string, Readonly<Record<SubwayDirection, PlatformDirection>>>;
  neighbors: Record<string, SubwayNeighbor>;
}

export interface TopologySnapshot {
  revision: number;
  registry: SubwayRegistry;
}
