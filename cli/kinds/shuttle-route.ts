import { z } from "zod";
import type { BusOverrideDoc } from "../../src/bus/schedule/bus-schedule.document";
import { toStopTimesIssues } from "../../src/bus/schedule/bus-schedule.rules";
import type { ScheduleEntry } from "../../src/bus/schedule/bus-schedule.wire";
import type { PublishedRun } from "../../src/bus/shuttle-facts/bus-shuttle-facts.document";
import type { SequenceStop } from "../../src/bus/stops/bus-stops.types";
import { toKstDate } from "../../src/shared/kst-date.util";
import { datasetKind, type Problem, type World } from "./kind";
import { type PublishedTerm, publishedTermsOf } from "./shuttle-days";
import { keysOf } from "./slices";
import { localized } from "./stop-fields";

type Route = Record<string, SequenceStop[]>;

const SHOWN_TIMES = 3;

const OVERRIDES = { database: "MONGO_DB_NAME_BUS_CAMPUS", collection: "bus_overrides" } as const;

const sequenceStop = z.strictObject({
  stopId: z.string().optional().describe("The stop's id; a place that is no stop has a label instead"),
  label: localized.optional().describe("The name of a place that is no stop; not together with stopId"),
  note: localized.optional().describe("Small text beside the stop"),
  detail: localized.optional().describe("Where exactly to stand, on this route only"),
  action: z.enum(["board", "alight"]).describe("What riders do here"),
  timing: z.enum(["scheduled", "estimated"]).describe("Whether the timetable gives a time here or the server estimates one"),
}) satisfies z.ZodType<SequenceStop>;

interface Misfit extends Problem {
  /** The school's timetable follows the stored stops, so a new number of stops is stored before the timetable that has it. */
  isStopCount: boolean;
  isNearestTerm: boolean;
}

const shownTimes = (times: readonly string[]): string => (times.length > SHOWN_TIMES ? [...times.slice(0, SHOWN_TIMES), `${times.length - SHOWN_TIMES} more`] : times).join(", ");

function termMisfits(serviceId: string, route: Route | null, { term, runs }: PublishedTerm, isNearestTerm: boolean): Misfit[] {
  const issues = toStopTimesIssues({ serviceId, entries: runs }, route === null ? {} : { [serviceId]: route });
  const timesByMisfit = new Map<string, { run: PublishedRun; message: string; times: string[] }>();
  for (const { path, message } of issues) {
    const run = runs[Number(path[1])] as PublishedRun;
    const key = `${run.routeType} ${message}`;
    timesByMisfit.set(key, { run, message, times: [...(timesByMisfit.get(key)?.times ?? []), run.time] });
  }
  return [...timesByMisfit.values()].map(({ run, message, times }) => {
    const stops = route?.[run.routeType];
    return {
      path: route === null ? [] : [run.routeType],
      message: `the published ${term} timetable does not fit: ${message} (${shownTimes(times)})`,
      isStopCount: stops !== undefined && stops.length !== run.stopTimes.length,
      isNearestTerm,
    };
  });
}

interface UnfitDay {
  date: string;
  routeType: string;
  message: string;
  times: string[];
}

function unfitDays(serviceId: string, route: Route, days: readonly BusOverrideDoc[]): UnfitDay[] {
  const byMisfit = new Map<string, UnfitDay>();
  for (const { date, entries = [] } of days) {
    for (const { path, message } of toStopTimesIssues({ serviceId, entries }, { [serviceId]: route })) {
      const { routeType = "", time = "" } = entries[Number(path[1])] as ScheduleEntry;
      const key = `${date} ${routeType} ${message}`;
      byMisfit.set(key, { date, routeType, message, times: [...(byMisfit.get(key)?.times ?? []), time] });
    }
  }
  return [...byMisfit.values()];
}

/** What the change makes wrong of the days stored apart from the timetable; `check` tells of each at the day itself. */
async function newlyUnfitDays(serviceId: string, { before, after }: { before: Route | null; after: Route }, world: World): Promise<Problem[]> {
  const today = toKstDate(world.now);
  const stored = await world.documents<BusOverrideDoc>(OVERRIDES, { serviceId });
  const ahead = stored.filter(({ date }) => date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  const known = new Set(before === null ? [] : unfitDays(serviceId, before, ahead).map((day) => JSON.stringify(day)));
  return unfitDays(serviceId, after, ahead)
    .filter((day) => !known.has(JSON.stringify(day)))
    .map(({ date, routeType, message, times }) => ({ path: [routeType], message: `shuttle-exception/${date} would no longer fit: ${message} (${shownTimes(times)}), so riders see wrong times there, or none, until you \`edit\` that day too` }));
}

const misfits = async (serviceId: string, route: Route | null, world: World): Promise<Misfit[]> =>
  (await publishedTermsOf(serviceId, world)).flatMap((term, i) => termMisfits(serviceId, route, term, i === 0));

export default datasetKind<Route>({
  kind: "shuttle-route",
  shows: "The stops a shuttle service calls at, in order, for each of its route types; a new service gets its stops right after the deploy that adds it, and its arrival estimates with the deploy after that",
  dataset: "bus-stops",
  slice: keysOf(["sequences"]),
  fields: z.record(z.string(), z.array(sequenceStop)) satisfies z.ZodType<Route>,
  label: (route) =>
    Object.entries(route)
      .map(([routeType, stops]) => `${routeType} ${stops.length} stops`)
      .join(", "),
  async problems({ name, before, after }, world) {
    const known = new Set(before === null ? [] : (await misfits(name, before, world)).map(({ message }) => message));
    return (await misfits(name, after, world))
      .filter(({ isStopCount, isNearestTerm, message }) => isNearestTerm && !isStopCount && !known.has(message))
      .map(({ path, message }) => ({ path, message: `${message}, so riders would see a run without its times: the timetable has to change first` }));
  },
  warnings: async (stored, name, world, before) => [
    ...(await misfits(name, stored, world)).map(({ path, message, isStopCount }) => ({
      path,
      message: isStopCount ? `${message}: riders see times at the wrong stops until a timetable with this many stops is published, which the publisher accepts only after this is stored` : `${message}, so riders see a run without its times`,
    })),
    ...(before === undefined ? [] : await newlyUnfitDays(name, { before, after: stored }, world)),
  ],
});
