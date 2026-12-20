import { toTimetabledCall } from "../../shared/call.util";
import type { RunStopTime, ShuttleRun } from "../eta/smart/bus-eta-smart.types";
import type { ShuttleStopRoute } from "../stop-index/bus-stop-index.types";
import { t } from "../../infra/i18n";
import type { SupportedLang } from "../../infra/types";
import { HEADSIGN_KEY_BY_ROUTE_TYPE, NEXT_RUN_COUNT } from "./bus-stop-arrivals.constants";
import { toTimetableArrival } from "./bus-stop-arrivals.mapper";
import type { RunCall, TimetableArrival } from "./bus-stop-arrivals.types";

const MINUTE_MS = 60_000;

export function toRunHeadsign(routeType: string, serviceLabel: string, lang: SupportedLang): string {
  const headsignKey = HEADSIGN_KEY_BY_ROUTE_TYPE[routeType];
  return headsignKey === undefined ? serviceLabel : t(headsignKey, lang);
}

type RunStop = Pick<ShuttleStopRoute, "routeType" | "sequenceIndex" | "action">;
type ListedCall = { listedAtMs: number; call: RunCall };

function toListedAtMs(departureAt: Date, { shownAt, isEstimated, latestEstimateAt }: RunStopTime): number {
  const shownAtMs = (shownAt ?? departureAt).getTime();
  const isTimetableTime = shownAt !== null && !isEstimated;
  return isTimetableTime || latestEstimateAt === null ? shownAtMs : Math.max(latestEstimateAt.getTime(), shownAtMs);
}

const NO_STOP_TIME: RunStopTime = { shownAt: null, isEstimated: false, latestEstimateAt: null, timetableAt: null };

function toListedCall(run: ShuttleRun, stop: RunStop): ListedCall {
  const stopTime = run.stopTimes[stop.sequenceIndex] ?? NO_STOP_TIME;
  const identity = { runId: run.runId, headsign: null, isFirstRun: run.isFirstOfDay, isLastRun: run.isLastOfDay };
  const call: RunCall = { ...toTimetabledCall(stopTime, stop.action, identity), runId: run.runId, runDepartureAt: run.departureAt };
  return { listedAtMs: toListedAtMs(run.departureAt, stopTime), call };
}

export function toTimetableArrivals(runs: readonly ShuttleRun[], stop: RunStop, now: Date): TimetableArrival[] {
  const fromMs = Math.floor(now.getTime() / MINUTE_MS) * MINUTE_MS;
  return runs
    .filter(({ routeType }) => routeType === stop.routeType)
    .map((run) => toListedCall(run, stop))
    .filter(({ listedAtMs }) => listedAtMs >= fromMs)
    .sort((a, b) => a.listedAtMs - b.listedAtMs)
    .slice(0, NEXT_RUN_COUNT)
    .map(({ call }) => toTimetableArrival(call));
}
