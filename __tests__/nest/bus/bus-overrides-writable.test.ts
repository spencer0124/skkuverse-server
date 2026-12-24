import { busOverrideDoc, writableBusOverride } from "../../../src/bus/schedule/bus-schedule.schema";
import { toStopTimesIssues } from "../../../src/bus/schedule/bus-schedule.rules";
import type { StopSequences } from "../../../src/bus/schedule/bus-schedule.types";
import { busStopsFixture } from "../../helpers/bus/bus-stops";

const { overrideViolations } = require("../../../scripts/lib/bus-overrides-validator");
const { parseTimetableFile, stopTimesMismatches } = require("../../../scripts/lib/campus-schedule-file");

type Run = Record<string, unknown>;

const RUN: Run = { time: "10:30", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:30", null] };
const VALUES: unknown[] = [null, 0, 1, 1.5, -1, true, "", "x", "9:30", "10:30", "24:00", "10:60", [], ["10:30"], ["10:30", null], ["10:30", "10:29"], ["10:30", null, "10:29"], ["10:30", "10:30"], [null, "10:30"], ["10:30", "x"], {}];

function runCases(): Array<[string, Run[]]> {
  const without = (field: string): Run => Object.fromEntries(Object.entries(RUN).filter(([key]) => key !== field));
  const changed = Object.keys(RUN).flatMap((field): Array<[string, Run[]]> => [
    [`without ${field}`, [without(field)]],
    ...VALUES.map((value): [string, Run[]] => [`with ${field}=${JSON.stringify(value)}`, [{ ...RUN, [field]: value }]]),
  ]);
  const later = { ...RUN, time: "11:00", stopTimes: ["11:00", null] };
  return [
    ...changed,
    ["none", []],
    ["with a stored position", [{ ...RUN, index: 1 }]],
    ["with an unknown key", [{ ...RUN, bus: 1 }]],
    ["in time order", [RUN, later]],
    ["out of time order", [later, RUN]],
    ["listed twice", [RUN, RUN]],
    ["at one time for two route types", [RUN, { ...RUN, routeType: "x" }]],
  ];
}

const overrideOf = (entries: Run[]) => ({ serviceId: "campus-jain", date: "2026-12-23", type: "replace", label: null, notices: [], entries });

function isTimetableAccepted(entries: Run[]): boolean {
  const pattern = { patternId: "p", days: [3], serviceIds: ["campus-jain"], entries };
  try {
    parseTimetableFile({ semester: "s", effectiveFrom: "2026-12-23", routeTypes: ["regular", "x", "9:30", "10:30", "24:00", "10:60"], patterns: [pattern] });
    return true;
  } catch {
    return false;
  }
}

describe("writableBusOverride", () => {
  it.each(runCases())("runs %s: accepts them exactly when the timetable file does, and never one the store refuses", (_name, entries) => {
    const doc = overrideOf(entries);

    const accepted = writableBusOverride.safeParse(doc).success;

    expect(accepted).toBe(isTimetableAccepted(entries));
    expect(accepted && (overrideViolations(doc).length > 0 || !busOverrideDoc.safeParse(doc).success)).toBe(false);
  });
});

describe("toStopTimesIssues", () => {
  const sequences = busStopsFixture().sequences as StopSequences;
  const stopTimes = [undefined, ["10:30", null], ["10:30", "11:30"], ["10:30", null, "11:30"], ["10:30", "10:40", "10:50", "11:00", "11:10"]];
  const cases = [...Object.keys(sequences), "fasttrack-inja"].flatMap((serviceId) =>
    ["regular", "hakbu", "up", "down", "x"].flatMap((routeType) => stopTimes.map((times) => [serviceId, routeType, times] as const)),
  );

  it.each(cases)("%s %s %j: finds a mismatch exactly when the timetable check does", (serviceId, routeType, times) => {
    const entries = [{ time: "10:30", routeType, busCount: 1, notes: null, ...(times && { stopTimes: times }) }];

    const issues = toStopTimesIssues({ serviceId, entries }, sequences);

    expect(issues).toHaveLength(stopTimesMismatches([{ serviceId, patternId: "p", entries }], sequences).length);
  });
});
