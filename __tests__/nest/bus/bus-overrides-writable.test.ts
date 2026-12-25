import { busOverrideDoc, writableBusOverride } from "../../../src/bus/schedule/bus-schedule.schema";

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

const ACCEPTED = new Set([
  'with time="10:30"',
  ...["x", "9:30", "10:30", "24:00", "10:60"].flatMap((text) => [`with routeType="${text}"`, `with notes="${text}"`]),
  "with notes=null",
  "with busCount=1",
  "without stopTimes",
  'with stopTimes=["10:30",null]',
  'with stopTimes=["10:30","10:30"]',
  "in time order",
  "at one time for two route types",
]);

describe("writableBusOverride", () => {
  it.each(runCases())("runs %s: accepted or refused as pinned, and never accepted when the server would drop it", (name, entries) => {
    const doc = overrideOf(entries);

    const accepted = writableBusOverride.safeParse(doc).success;

    expect(accepted).toBe(ACCEPTED.has(name));
    expect(accepted && !busOverrideDoc.safeParse(doc).success).toBe(false);
  });

  it("names every accepted case as one of the runs", () => {
    const names = new Set(runCases().map(([name]) => name));

    expect([...ACCEPTED].filter((name) => !names.has(name))).toEqual([]);
  });
});
