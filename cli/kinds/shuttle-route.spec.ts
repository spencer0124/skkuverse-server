import { asTermVersion, campusTermVersions, commuteTermVersions } from "../../__tests__/helpers/bus/shuttle-facts";
import { kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import type { SequenceStop } from "../../src/bus/stops/bus-stops.types";
import type { DatasetKind } from "./kind";
import shuttleRoute from "./shuttle-route";

type Route = Record<string, SequenceStop[]>;

const kind = shuttleRoute as unknown as Required<DatasetKind<Route>>;
const JEONGJA = "commute-jeongja";

const [pilot] = commuteTermVersions("jeongja") as [Record<string, any>];
const runsOf = (term: Record<string, any>): Array<{ routeType: string; stopTimes: unknown[] }> => term.facts.services[0].timetable.flatMap(({ runs }: { runs: unknown[] }) => runs);
const stop = (stopId: string, timing: SequenceStop["timing"]): SequenceStop => ({ stopId, action: "board", timing });
const fitting: Route = Object.fromEntries(runsOf(pilot).map(({ routeType, stopTimes }) => [routeType, stopTimes.map((time, i) => stop(`stop-${i}`, time === null ? "estimated" : "scheduled"))]));
const ROUTE_TYPES = Object.keys(fitting);
const [first] = ROUTE_TYPES as [string];

const DURING_THE_PILOT = "2026-10-20T03:00:00Z";
const worldWith = (terms: unknown[], now = DURING_THE_PILOT) => kindWorld({ now, documents: { content_terms: terms } });
const longer = { ...fitting, [first]: [...fitting[first]!, stop("one-more", "estimated")] };
const refusals = (before: Route | null, after: Route | null, world = worldWith([pilot])) => Promise.resolve(kind.problems({ verb: "apply", name: JEONGJA, before, after }, world)).then(said);
const warnings = (route: Route, world = worldWith([pilot])) => Promise.resolve(kind.warnings(route, JEONGJA, world)).then(said);

describe("shuttle-route", () => {
  it("passes stops that fit the published timetable, and any stops while none is published", async () => {
    expect(await refusals(null, fitting)).toEqual([]);
    expect(await warnings(fitting)).toEqual([]);
    expect(await warnings(longer, worldWith([]))).toEqual([]);
  });

  it("warns about another number of stops, and does not refuse it: the timetable that has it is accepted only afterwards", async () => {
    expect(await refusals(fitting, longer)).toEqual([]);
    expect(await warnings(longer)).toEqual([expect.stringMatching(new RegExp(`^${first}: the published 2026 semester2 timetable does not fit: \\d+ stop times for a sequence of \\d+ stops \\(.*riders see times at the wrong stops`))]);
  });

  it("refuses a stop the timetable gives no time to, a route type that still runs, and the removal of a service that does", async () => {
    const untimed = Object.fromEntries(Object.entries(fitting).map(([routeType, stops]) => [routeType, stops.map((each) => ({ ...each, timing: "scheduled" as const }))]));
    const { [first]: dropped, ...rest } = fitting;
    void dropped;

    expect(await refusals(fitting, untimed)).toEqual(expect.arrayContaining([expect.stringContaining("which the sequence schedules")]));
    expect(await refusals(fitting, rest)).toEqual([expect.stringContaining(`no stop sequence for route type ${first}`)]);
    expect(await refusals(fitting, null)).toEqual(expect.arrayContaining([expect.stringContaining(`no stop sequence for ${JEONGJA}`)]));
  });

  it("does not hold a misfit that was there before against another edit", async () => {
    const { [first]: dropped, ...rest } = fitting;
    void dropped;
    const renoted = Object.fromEntries(Object.entries(rest).map(([routeType, stops]) => [routeType, stops.map((each) => ({ ...each, note: { ko: "공사 중" } }))]));

    expect(await refusals(rest, renoted)).toEqual([]);
    expect(await warnings(renoted)).toEqual([expect.stringContaining("riders see a run without its times")]);
  });

  it("only warns about a later term, and leaves one that is over out", async () => {
    const next = asTermVersion(pilot, { year: 2027, kind: "semester1" }, 1, { dates: { start: "2027-03-02", end: "2027-06-19" } });
    for (const { runs } of next.facts.services[0].timetable) for (const run of runs) run.routeType = "another";
    const afterThePilot = "2027-01-10T03:00:00Z";

    expect(await refusals(null, fitting, worldWith([pilot, next]))).toEqual([]);
    expect(await warnings(fitting, worldWith([pilot, next]))).toEqual([expect.stringContaining("the published 2027 semester1 timetable does not fit: bus-stops holds no stop sequence for route type another")]);
    expect(await warnings(longer, worldWith([pilot], afterThePilot))).toEqual([]);
  });

  it("tells the term of a timetable without dates from the school's calendar", async () => {
    const said2026 = async (now: string) => Promise.resolve(kind.warnings({}, "campus-inja", worldWith(campusTermVersions(), now))).then((found) => [...new Set(said(found).map((line) => /published (\d+ \w+)/.exec(line)?.[1]))]);

    expect(await said2026("2026-07-20T03:00:00Z")).toEqual(["2026 summer", "2026 semester2"]);
    expect(await said2026("2026-10-20T03:00:00Z")).toEqual(["2026 semester2"]);
    expect(await said2026("2027-01-20T03:00:00Z")).toEqual([]);
  });
});
