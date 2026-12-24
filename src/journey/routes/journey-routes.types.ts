import type { StopCall } from "../../shared/call.types";
import type { DepartureBoard } from "../../shared/departure.types";
import type { Place } from "../../shared/place.wire";
import type { Vehicle } from "../../shared/vehicle.wire";
import type { JourneyLine, RideLeg, TransferLeg, WalkLeg } from "../journey.document";
import type { WARNING_MESSAGES } from "./journey-routes.constants";
import type { JourneyRoutes } from "./journey-routes.wire";

export type ServedRoute = JourneyRoutes["routes"][number];
export type ServedOption = ServedRoute["options"][number];
export type ServedLeg = ServedOption["legs"][number];

export interface CitedLegPlace {
  ref: string;
  platformId: string | null;
}

export type LegBoards = ReadonlyMap<number, DepartureBoard | Error>;

export interface PlanContext {
  now: Date;
  catchMarginSec: number;
  lineById: ReadonlyMap<string, JourneyLine>;
  boards: LegBoards;
  publicHolidays: ReadonlySet<string>;
}

export interface PlannedStep {
  leg: WalkLeg | TransferLeg;
  startAt: Date;
  endAt: Date;
}

export interface PlannedRide {
  leg: RideLeg;
  line: JourneyLine;
  board: StopCall;
  alight: StopCall;
  later: StopCall[];
  upcoming: StopCall[];
  stops: readonly Place[] | null;
  vehicles: Vehicle[];
  waitSec: number;
  observedAt: Date | null;
}

export type PlannedLeg = PlannedStep | PlannedRide;

export interface PlannedWarning {
  code: keyof typeof WARNING_MESSAGES;
  legIndex: number;
}

export type PlannedOption =
  | { status: "running"; leaveAt: Date; arriveAt: Date; legs: PlannedLeg[]; warnings: PlannedWarning[] }
  | { status: "notRunning"; reason: "ended" | "notStarted" | "unavailable"; nextServiceAt: Date | null };
