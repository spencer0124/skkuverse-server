import type { StopCall } from "../../shared/call.types";
import { toAlightTime, toBoardTime } from "../../shared/call.util";
import type { Departure, DepartureBoard } from "../../shared/departure.types";
import { isKstWeekend, toKstDate, toKstTimeOfDay } from "../../shared/kst-date.util";
import type { JourneyOption, RideLeg } from "../journey.document";
import { ESTIMATE_UNCERTAINTY_SEC, MAX_LATER_CALLS, MAX_UPCOMING_CALLS, SERVICE_DAY_START_MS, TIGHT_TRANSFER_SEC } from "./journey-routes.constants";
import type { PlanContext, PlannedLeg, PlannedOption, PlannedRide, PlannedStep, PlannedWarning } from "./journey-routes.types";

const MINUTE_MS = 60_000;
const BASIS_RANK: Readonly<Record<StopCall["basis"], number>> = { timetable: 0, provider: 1, estimate: 2 };
const NO_INSTANTS = { expectedArrivalAt: null, expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: null };
const UNKNOWN_RUN = { stopsAway: null, runId: null, vehicleId: null, headsign: null, isFirstRun: null, isLastRun: null, isExpress: null, providerText: null };

type Ride = { planned: PlannedRide; boardAtMs: number; alightAtMs: number };

export function toLegBasis(board: StopCall, alight: StopCall): StopCall["basis"] {
  return BASIS_RANK[alight.basis] > BASIS_RANK[board.basis] ? alight.basis : board.basis;
}

const timeMsOf = (call: StopCall): number => toBoardTime(call)?.getTime() ?? Number.NaN;

function isCatchable({ board }: Departure, readyAtMs: number, { vehicles }: DepartureBoard): boolean {
  return timeMsOf(board) >= readyAtMs && (board.vehicleId === null || vehicles[board.vehicleId]?.seatsLeft !== 0);
}

function toHeadwayDeparture({ continuation, departures }: DepartureBoard, readyAtMs: number): Departure | null {
  if (continuation.kind !== "headway" || (continuation.serviceEndsAt !== null && readyAtMs >= continuation.serviceEndsAt.getTime())) return null;
  const board: StopCall = { status: "unknown", ...NO_INSTANTS, expectedArrivalAt: new Date(readyAtMs + continuation.headwaySec * 500), basis: "estimate", ...UNKNOWN_RUN };
  return { lineId: departures[0]?.lineId ?? "", board, alight: null, observedAt: null };
}

function toAlight({ board, alight }: Departure, { rideMinutes, rideMinutesBands }: RideLeg, { boardAt, publicHolidays }: { boardAt: Date } & Pick<PlanContext, "publicHolidays">): StopCall {
  if (alight) return alight;
  const isHoliday = !Number.isNaN(boardAt.getTime()) && publicHolidays.has(toKstDate(boardAt));
  const dayType = isKstWeekend(boardAt) || isHoliday ? "weekend" : "weekday";
  const minutes = rideMinutesBands?.[dayType]?.filter((band) => band.from <= toKstTimeOfDay(boardAt)).at(-1)?.minutes ?? rideMinutes;
  return { ...board, status: "unknown", ...NO_INSTANTS, expectedArrivalAt: new Date(boardAt.getTime() + minutes * MINUTE_MS), basis: "estimate", stopsAway: null, providerText: null };
}

function toRide(leg: RideLeg, board: DepartureBoard, { arrivedAtMs, readyAtMs, nowMs, line, publicHolidays }: { arrivedAtMs: number; readyAtMs: number; nowMs: number; line: PlannedRide["line"] } & Pick<PlanContext, "publicHolidays">): Ride | null {
  const catchable = board.departures.filter((departure) => isCatchable(departure, readyAtMs, board));
  const boarded = catchable[0] ?? toHeadwayDeparture(board, readyAtMs);
  if (!boarded) return null;
  const boardAtMs = timeMsOf(boarded.board);
  const alight = toAlight(boarded, leg, { boardAt: new Date(boardAtMs), publicHolidays });
  const later = catchable.slice(1, 1 + MAX_LATER_CALLS).map((departure) => departure.board);
  const upcoming = board.departures.filter((departure) => isCatchable(departure, nowMs, board)).slice(0, MAX_UPCOMING_CALLS).map((departure) => departure.board);
  const vehicles = [...new Set([boarded.board, alight, ...later, ...upcoming].flatMap((call) => call.vehicleId ?? []))].flatMap((id) => board.vehicles[id] ?? []);
  const planned = { leg, line, board: boarded.board, alight, later, upcoming, stops: boarded.stops ?? board.stops ?? null, vehicles, waitSec: Math.round((boardAtMs - arrivedAtMs) / 1000), observedAt: boarded.observedAt };
  return { planned, boardAtMs, alightAtMs: toAlightTime(alight)?.getTime() ?? Number.NaN };
}

function timedBack(steps: readonly PlannedStep[], leaveAtMs: number): PlannedStep[] {
  let atMs = leaveAtMs;
  return steps.map((step) => {
    const startAt = new Date(atMs);
    atMs += step.leg.minutes * MINUTE_MS;
    return { ...step, startAt, endAt: new Date(atMs) };
  });
}

type FirstRide = { leaveAtMs: number; boardAtMs: number; nextServiceAt: Date | null };

function toChainNextServiceAt(first: FirstRide | null, endedNextAt: Date | null, readyAtMs: number): Date | null {
  if (first === null || endedNextAt === null) return endedNextAt;
  return new Date(Math.max(endedNextAt.getTime() - (readyAtMs - first.boardAtMs), first.nextServiceAt?.getTime() ?? 0));
}

function toArrivalUncertaintySec({ board, alight }: PlannedRide, { continuation }: DepartureBoard): number {
  if (toLegBasis(board, alight) !== "estimate") return 0;
  const headwaySec = continuation.kind === "headway" && board.runId === null && board.vehicleId === null ? continuation.headwaySec : 0;
  return ESTIMATE_UNCERTAINTY_SEC + headwaySec / 2;
}

function toConnectionWarnings({ board, waitSec }: PlannedRide, arrivingUncertaintySec: number | null, legIndex: number): PlannedWarning[] {
  if (arrivingUncertaintySec === null) return [];
  const isNamedEstimate = board.basis === "estimate" && (board.runId !== null || board.vehicleId !== null);
  const riskSec = Math.max(arrivingUncertaintySec, isNamedEstimate ? ESTIMATE_UNCERTAINTY_SEC : 0);
  const codes = [...(waitSec < TIGHT_TRANSFER_SEC ? ["tightTransfer" as const] : []), ...(waitSec < riskSec ? ["connectionAtRisk" as const] : [])];
  return codes.map((code) => ({ code, legIndex }));
}

function toNoService(nextServiceAt: Date | null, now: Date): PlannedOption {
  const [nextDate, nowDate] = [nextServiceAt, now].map((at) => (at && !Number.isNaN(at.getTime()) ? toKstDate(new Date(at.getTime() - SERVICE_DAY_START_MS)) : null));
  return { status: "notRunning", reason: nextDate !== null && nextDate === nowDate ? "notStarted" : "ended", nextServiceAt };
}

export function planOption(option: JourneyOption, { now, catchMarginSec, lineById, boards, publicHolidays }: PlanContext): PlannedOption {
  const [marginMs, legs, warnings]: [number, PlannedLeg[], PlannedWarning[]] = [catchMarginSec * 1000, [], []];
  let atMs = now.getTime();
  let first: FirstRide | null = null;
  let arrivingUncertaintySec: number | null = null;
  for (const [index, leg] of option.legs.entries()) {
    if (leg.kind !== "ride") {
      legs.push({ leg, startAt: new Date(atMs), endAt: new Date(atMs + leg.minutes * MINUTE_MS) });
      atMs += leg.minutes * MINUTE_MS;
      continue;
    }
    const [board, line] = [boards.get(index), lineById.get(leg.line)];
    if (!board || board instanceof Error || !line) return { status: "notRunning", reason: "unavailable", nextServiceAt: null };
    const ride = toRide(leg, board, { arrivedAtMs: atMs, readyAtMs: atMs + marginMs, nowMs: now.getTime(), line, publicHolidays });
    if (!ride) return toNoService(toChainNextServiceAt(first, board.nextServiceAt, atMs + marginMs), now);
    if (first === null) {
      first = { leaveAtMs: Math.max(now.getTime(), ride.boardAtMs - (atMs - now.getTime()) - marginMs), boardAtMs: ride.boardAtMs, nextServiceAt: board.nextServiceAt };
      legs.splice(0, legs.length, ...timedBack(legs as PlannedStep[], first.leaveAtMs));
      ride.planned.waitSec = Math.round((ride.boardAtMs - (first.leaveAtMs + atMs - now.getTime())) / 1000);
    }
    warnings.push(...toConnectionWarnings(ride.planned, arrivingUncertaintySec, index));
    arrivingUncertaintySec = toArrivalUncertaintySec(ride.planned, board);
    legs.push(ride.planned);
    atMs = ride.alightAtMs;
  }
  return { status: "running", leaveAt: new Date(first === null ? now.getTime() : first.leaveAtMs), arriveAt: new Date(atMs), legs, warnings };
}

export function toOptionOrder(options: readonly PlannedOption[]): number[] {
  const arrivals = options.map((option) => (option.status === "running" ? option.arriveAt.getTime() : Number.POSITIVE_INFINITY));
  const arrivalAt = (index: number): number => arrivals[index] ?? Number.POSITIVE_INFINITY;
  return arrivals.map((_arrival, index) => index).sort((a, b) => arrivalAt(a) - arrivalAt(b) || a - b);
}
