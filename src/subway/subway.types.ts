import type { z } from "zod";
import type { SupportedLang } from "../infra/types";
import type { subwayNetwork, subwayRegistryFile } from "./subway.schema";

export type LocalizedName = Readonly<Record<SupportedLang, string>>;

export type SubwayDirection = "up" | "down";

export type NetworkStation = z.output<typeof subwayNetwork>["stations"][number];
export type NetworkPlatform = NetworkStation["platforms"][number];

export type SubwayRegistry = z.output<typeof subwayRegistryFile>;
export type SubwayLine = SubwayRegistry["lines"][number];
export type LineMarker = SubwayLine["marker"];
export type SubwayStation = SubwayRegistry["stations"][number];
export type SubwayPlatform = SubwayStation["platforms"][number];
export type SubwayNeighbor = SubwayRegistry["neighbors"][string];
export type PlatformDirection = SubwayPlatform["directions"]["up"];
export type PlatformTimetable = SubwayPlatform["timetable"];
export type TrainNumbering = SubwayLine["seoul"]["trainNumbers"];

export interface NetworkIssue {
  path: Array<string | number>;
  message: string;
}

export interface SubwayNetwork {
  lines: readonly SubwayLine[];
  stations: readonly NetworkStation[];
}

export type TrainState = "approaching" | "arrived" | "departed";

export interface TrainEvent {
  trainNo: string;
  platformId: string;
  state: TrainState;
  stateChangedAt: Date;
  destination: string;
  reportedDirection?: SubwayDirection;
}

export interface CountdownRow {
  trainNo: string;
  platformId: string;
  generatedAt: Date;
  remainingSec: number;
}

export interface ProviderObservations {
  source: string;
  events: readonly TrainEvent[];
  countdownRows: readonly CountdownRow[];
}

export interface SubwayProvider {
  observe(): Promise<ProviderObservations>;
}
