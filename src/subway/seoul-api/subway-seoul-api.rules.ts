import { captureGroups } from "../../shared/regex.util";
import type { TrainNumbering } from "../subway.types";

const MAX_ARRIVAL_ROW_AGE_MS = 180_000;
const MAX_ARRIVAL_ROW_AHEAD_MS = 30_000;

const OPERATOR_LETTERED_NO = /^[A-Z]?(\d{1,4})[A-Z]?$/;
const TRAINSET_NO = /^\d{1,4}$/;
const TRAIN_NO_DIGITS = 4;
// Line 2 position rows lead with another digit than the timetable's `2` (`3361` for `2361`), the last three digits and
// parity alike; branch trains lead with `1` or `5`.
const MAIN_LINE_CIRCLE_NO = /^[02-46-8](\d{3})$/;
const CIRCLE_TRAIN_NO_PREFIX = "2";
const BRANCH_DESTINATIONS: ReadonlySet<string> = new Set(["성수지선", "신도림지선"]);

export function isArrivalRowInWindow(generatedAt: Date, fetchedAt: Date): boolean {
  const aheadMs = generatedAt.getTime() - fetchedAt.getTime();
  return aheadMs <= MAX_ARRIVAL_ROW_AHEAD_MS && -aheadMs <= MAX_ARRIVAL_ROW_AGE_MS;
}

export function toTimetableTrainNo(raw: string, numbering: TrainNumbering, destination?: string): string | null {
  if (numbering === "circle") return toCircleTrainNo(raw, destination);
  if (numbering === "trainset") return TRAINSET_NO.test(raw) ? raw : null;
  const groups = captureGroups(raw, OPERATOR_LETTERED_NO, 1);
  return groups ? groups[0].padStart(TRAIN_NO_DIGITS, "0") : null;
}

function toCircleTrainNo(raw: string, destination: string | undefined): string | null {
  const groups = captureGroups(raw, MAIN_LINE_CIRCLE_NO, 1);
  const isBranchDestination = destination !== undefined && BRANCH_DESTINATIONS.has(destination);
  return groups && !isBranchDestination ? `${CIRCLE_TRAIN_NO_PREFIX}${groups[0]}` : null;
}
