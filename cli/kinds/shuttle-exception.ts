import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { BusOverrideDoc } from "../../src/bus/schedule/bus-schedule.document";
import { toOverrideDateIssues, toStopTimesIssues } from "../../src/bus/schedule/bus-schedule.rules";
import { busOverrideDoc, writableBusOverride } from "../../src/bus/schedule/bus-schedule.schema";
import type { OverrideIssue, StopSequences } from "../../src/bus/schedule/bus-schedule.types";
import type { ScheduleDay, ScheduleEntry } from "../../src/bus/schedule/bus-schedule.wire";
import { toKstDayBounds } from "../../src/shared/kst-date.util";
import { refuse } from "../output/answer";
import { type Change, collectionKind, type Problem, type World } from "./kind";
import { contentOf, SERVICE_IDS, shuttleDaysOn } from "./shuttle-days";

const [replacedDay] = writableBusOverride.options;

const serviceDay = z.strictObject({
  label: replacedDay.shape.label,
  notices: replacedDay.shape.notices.describe("Shown above the runs, after the service's standing notices; a day without runs must say why here"),
  runs: z.array(replacedDay.shape.entries.element).describe("Every run of the day in time order, the regular ones too; [] is a day without the shuttle"),
});

const exceptionFields = z
  .partialRecord(z.enum(SERVICE_IDS), serviceDay)
  .describe("Each shuttle service's whole day, as riders see it now; only a service you change gets an exception, so leave every other block as it is");

type ServiceDay = z.output<typeof serviceDay>;
type Exceptions = Record<string, ServiceDay>;

const OVERRIDES = { database: "MONGO_DB_NAME_BUS_CAMPUS", collection: "bus_overrides" } as const;

const without = <T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>;

const toRuns = (entries: readonly ScheduleEntry[]): ServiceDay["runs"] => entries.map((entry) => without(entry, "index", "eta") as ServiceDay["runs"][number]);

/** What a file says of a day: neither the service's standing notices nor the runs of a service that has not started. */
const toServiceDay = ({ display, label = null, notices, schedule }: ScheduleDay): ServiceDay => ({
  label,
  notices: notices.filter(({ source }) => source !== "service").map((notice) => without(notice, "source") as ServiceDay["notices"][number]),
  runs: display === "schedule" ? toRuns(schedule) : [],
});

const toExceptions = (documents: readonly BusOverrideDoc[]): Exceptions =>
  Object.fromEntries(
    documents.map(({ serviceId, type, label = null, notices, entries = [] }) => [serviceId, { label, notices: notices as ServiceDay["notices"], runs: type === "replace" ? toRuns(entries) : [] }]),
  );

function toDocument(serviceId: string, date: string, { label, notices, runs }: ServiceDay): BusOverrideDoc {
  const said = { serviceId, date, label, notices };
  return runs.length === 0 ? { ...said, type: "noService" } : { ...said, type: "replace", entries: runs };
}

const toDocuments = (exceptions: Exceptions, date: string): BusOverrideDoc[] => Object.entries(exceptions).map(([serviceId, day]) => toDocument(serviceId, date, day));

function refuseMissing(file: Exceptions, date: string): void {
  const missing = SERVICE_IDS.filter((serviceId) => !Object.hasOwn(file, serviceId));
  if (missing.length === 0) return;
  throw refuse({
    things: [`shuttle-exception/${date}`],
    why: "some shuttles are missing from the file, which does not say whether their runs go or stay; put each block back as `edit` wrote it, and set its runs to [] for a day without that shuttle",
    problems: missing.map((serviceId) => ({ thing: `shuttle-exception/${date}`, path: serviceId, message: "is missing" })),
  });
}

async function toStored(file: Exceptions, date: string, world: World): Promise<Exceptions | null> {
  refuseMissing(file, date);
  const documents = await world.documents<BusOverrideDoc>(OVERRIDES, { date });
  const stored = toExceptions(documents);
  const kept = (await shuttleDaysOn(date, documents, world)).flatMap(({ serviceId, usual, shown }): Array<[string, ServiceDay]> => {
    const day = file[serviceId] as ServiceDay;
    if (!isDeepStrictEqual(day, toServiceDay(shown))) return isDeepStrictEqual(day, toServiceDay(usual)) ? [] : [[serviceId, day]];
    return stored[serviceId] ? [[serviceId, stored[serviceId]]] : [];
  });
  const unknown = Object.entries(file).filter(([serviceId]) => !SERVICE_IDS.includes(serviceId));
  return kept.length + unknown.length === 0 ? null : Object.fromEntries([...kept, ...unknown]);
}

const inService = (serviceId: string, issues: readonly OverrideIssue[]): Problem[] =>
  issues.map(({ path: [field, ...rest], message }) => ({ path: [serviceId, ...(field === undefined || field === "date" ? [] : [field === "entries" ? "runs" : field]), ...rest], message }));

async function suspensionOf(serviceId: string, date: string, world: World): Promise<Problem[]> {
  const { suspend } = await contentOf(serviceId, world);
  return inService(serviceId, toOverrideDateIssues(date, { now: toKstDayBounds(date).startsAt, suspend }));
}

async function stopTimesProblems(serviceId: string, date: string, day: ServiceDay, world: World): Promise<Problem[]> {
  const sequence = (await world.value(`shuttle-route/${serviceId}`)) as StopSequences[string] | null;
  return inService(serviceId, toStopTimesIssues({ serviceId, entries: day.runs }, sequence === null ? {} : { [serviceId]: sequence }));
}

async function dayProblems(serviceId: string, date: string, day: ServiceDay, world: World): Promise<Problem[]> {
  const parsed = writableBusOverride.safeParse(toDocument(serviceId, date, day));
  const issues = parsed.success ? [] : parsed.error.issues.map(({ path, message }) => ({ path: path as OverrideIssue["path"], message }));
  return [...inService(serviceId, issues), ...(await stopTimesProblems(serviceId, date, day, world))];
}

const changedDays = ({ before, after }: Pick<Change<Exceptions>, "before" | "after">): Array<[string, ServiceDay]> =>
  Object.entries(after ?? {}).filter(([serviceId, day]) => !isDeepStrictEqual(before?.[serviceId], day));

function remarkOf({ display, label, notices }: ScheduleDay): string | null {
  switch (display) {
    case "schedule":
      return null;
    case "noService":
      return `a rest day (${label}), no run`;
    case "notPosted":
      return "the school has not posted this term's timetable, so no run is known";
    case "upcoming":
      return `not started yet, so it has no run on this day: ${notices.at(-1)?.text}`;
    case "ended":
      return "ended, no run";
    default:
      return "no run on this day";
  }
}

const runCount = (runs: readonly unknown[]): string => (runs.length === 0 ? "no service" : `${runs.length} ${runs.length === 1 ? "run" : "runs"}`);

export default collectionKind<Exceptions, BusOverrideDoc>({
  kind: "shuttle-exception",
  shows: "One date, YYYY-MM-DD, on which shuttles run otherwise than their timetable: none at all, extra runs or other times; a whole term's timetable comes from the school's posting, not from here",
  fields: exceptionFields,
  documents: {
    ...OVERRIDES,
    filter: (date) => (date === undefined ? {} : { date }),
    key: ["serviceId", "date"],
    nameOf: ({ date }) => date,
    schema: busOverrideDoc,
    toValue: toExceptions,
    toDocuments,
  },
  label: (exceptions) =>
    Object.entries(exceptions)
      .map(([serviceId, { runs }]) => `${serviceId}: ${runCount(runs)}`)
      .join(", "),
  closed: (date, now) => toOverrideDateIssues(date, { now, suspend: null })[0]?.message ?? null,
  async toFile(stored, date, world) {
    const days = await shuttleDaysOn(date, toDocuments(stored ?? {}, date), world);
    return Object.fromEntries(days.map(({ serviceId, shown }) => [serviceId, toServiceDay(shown)]));
  },
  toStored,
  problems: async ({ name: date, ...change }, world) => (await Promise.all(changedDays(change).map(([serviceId, day]) => dayProblems(serviceId, date, day, world)))).flat(),
  editProblems: async ({ name: date, ...change }, world) => (await Promise.all(changedDays(change).map(([serviceId]) => suspensionOf(serviceId, date, world)))).flat(),
  async remarks(stored, date, world) {
    const serviceIdsByRemark = new Map<string, string[]>();
    for (const { serviceId, usual } of await shuttleDaysOn(date, toDocuments(stored ?? {}, date), world)) {
      const [suspension] = await suspensionOf(serviceId, date, world);
      const remark = suspension?.message ?? (stored?.[serviceId] ? "an exception is stored already: the file holds it, not the timetable" : remarkOf(usual));
      if (remark !== null) serviceIdsByRemark.set(remark, [...(serviceIdsByRemark.get(remark) ?? []), serviceId]);
    }
    return [...serviceIdsByRemark].map(([remark, serviceIds]) => ({ path: [], message: `${serviceIds.join(", ")}: ${remark}` }));
  },
  async warnings(stored, date, world) {
    const found = Object.entries(stored).map(async ([serviceId, day]) => [...(await suspensionOf(serviceId, date, world)), ...(await stopTimesProblems(serviceId, date, day, world))]);
    return (await Promise.all(found)).flat();
  },
});
