import type { ServiceContent } from "../../src/bus/schedule-content/bus-schedule-content.schema";
import type { BusOverrideDoc } from "../../src/bus/schedule/bus-schedule.document";
import { toKstDate } from "../../src/shared/kst-date.util";
import { datasetKind, type Problem, type World } from "./kind";
import { keysOf } from "./slices";

const OVERRIDES = { database: "MONGO_DB_NAME_BUS_CAMPUS", collection: "bus_overrides" } as const;

const isWithin = (date: string, suspend: ServiceContent["suspend"]): boolean => suspend !== null && suspend.from <= date && date <= suspend.until;

async function newlyHidden({ suspend }: ServiceContent, serviceId: string, world: World, before: ServiceContent | null): Promise<Problem[]> {
  if (suspend === null) return [];
  const today = toKstDate(world.now);
  const exceptions = await world.documents<BusOverrideDoc>(OVERRIDES, { serviceId });
  const dates = exceptions.map(({ date }) => date).filter((date) => date >= today && isWithin(date, suspend) && !isWithin(date, before?.suspend ?? null));
  if (dates.length === 0) return [];
  return [{ path: ["suspend"], message: `hides what is stored for ${dates.sort().map((date) => `shuttle-exception/${date}`).join(", ")}: riders would see neither its runs nor its notice. Leave them stored if the break is meant to cover those days, or make it shorter` }];
}

export default datasetKind<ServiceContent>({
  kind: "shuttle-notice",
  shows: "The standing notices of a shuttle service on its timetable page, and a break of several days in a row without it; a single day is a shuttle-exception",
  dataset: "bus-service-notices",
  slice: keysOf(["services"]),
  label: ({ notices, suspend }) => `${suspend === null ? "" : `suspended ${suspend.from} to ${suspend.until}, `}${notices[0]?.text ?? "no notice"}`,
  warnings: (stored, name, world, before) => (before === undefined ? [] : newlyHidden(stored, name, world, before)),
});
