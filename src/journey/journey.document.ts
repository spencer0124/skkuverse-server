import type { SupportedLang } from "../infra/types";
import type { LatLng } from "../shared/lat-lng.types";
import type { JourneySourceId } from "./journey.types";

export type LocalizedName = Readonly<Record<SupportedLang, string>>;
export type RideMode = "shuttle" | "bus" | "expressBus" | "subway";

export interface JourneyLine {
  id: string;
  source: JourneySourceId;
  sourceLineId: string;
  mode: RideMode;
  name: LocalizedName;
  color: string;
  icon: string;
}

export interface WalkLeg {
  kind: "walk";
  from: string;
  to: string;
  minutes: number;
  distanceM: number;
  evidence: string;
  path?: LatLng[];
}

export interface TransferLeg {
  kind: "transfer";
  at: string;
  fromPlatformId: string;
  toPlatformId: string;
  minutes: number;
  evidence: string;
}

export interface LegStop {
  place: string;
  platformId?: string;
}

export interface RideMinutesBand {
  from: string;
  minutes: number;
}

export interface RideLeg {
  kind: "ride";
  line: string;
  board: LegStop;
  alight: LegStop;
  rideMinutes: number;
  rideMinutesBands?: { weekday?: RideMinutesBand[]; weekend?: RideMinutesBand[] };
  evidence: string;
}

export type JourneyLeg = WalkLeg | TransferLeg | RideLeg;

export interface JourneyOption {
  id: string;
  name: LocalizedName;
  mode: RideMode;
  legs: JourneyLeg[];
}

export interface JourneyRoute {
  id: string;
  name: LocalizedName;
  from: string;
  to: string;
  options: JourneyOption[];
}

export interface JourneyRoutesData {
  catchMarginSec: number;
  lines: JourneyLine[];
  routes: JourneyRoute[];
}

export interface JourneyRoutesDatasetDoc {
  _id: string;
  revision: number;
  data: JourneyRoutesData;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredJourneyRoutes = Pick<JourneyRoutesDatasetDoc, "revision" | "data">;
