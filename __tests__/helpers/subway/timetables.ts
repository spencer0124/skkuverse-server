import fs from "fs";
import path from "path";
import type { Db as MongoDb } from "mongodb";
import type { CalendarService } from "../../../src/calendar/calendar.service";
import type { Clock } from "../../../src/infra/clock";
import type { SubwayTimetableRepository } from "../../../src/subway/timetable/subway-timetable.repository";
import type { SubwayTimetableService } from "../../../src/subway/timetable/subway-timetable.service";
import type { Timetable } from "../../../src/subway/timetable/subway-timetable.types";
import { FakeCalendarService } from "../fakes/calendar/calendar.service.fake";
import { asReal } from "../fakes/public-of";
import { FakeSubwayTimetableRepository } from "../fakes/subway/subway-timetable.repository.fake";

type ServiceModule = typeof import("../../../src/subway/timetable/subway-timetable.service");

const STORED_AT: Clock = { now: () => new Date("2026-10-20T03:00:00.000Z") };

export const SUBWAY_TIMETABLES_FIXTURE_DIR = path.join(__dirname, "../../nest/subway/fixtures/subway-timetables");

export function subwayTimetableFixtureFiles(): Array<{ file: string; table: Timetable }> {
  return fs
    .readdirSync(SUBWAY_TIMETABLES_FIXTURE_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((file) => {
      const raw = JSON.parse(fs.readFileSync(path.join(SUBWAY_TIMETABLES_FIXTURE_DIR, file), "utf8")) as Timetable & { _about?: string };
      delete raw._about;
      return { file, table: raw };
    });
}

export function subwayTimetablesFixture(): Timetable[] {
  return subwayTimetableFixtureFiles().map(({ table }) => table);
}

export function storedSubwayTimetableRepository(tables: readonly Timetable[] = subwayTimetablesFixture()): FakeSubwayTimetableRepository {
  const repository = new FakeSubwayTimetableRepository();
  repository.storeTables(tables);
  return repository;
}

export function storedSubwayTimetableService({
  repository = storedSubwayTimetableRepository(),
  holidays = new FakeCalendarService(),
  clock = STORED_AT,
}: { repository?: FakeSubwayTimetableRepository; holidays?: FakeCalendarService; clock?: Clock } = {}): SubwayTimetableService {
  const { SubwayTimetableService: Service } = require("../../../src/subway/timetable/subway-timetable.service") as ServiceModule;
  return new Service(asReal<CalendarService>(holidays), asReal<SubwayTimetableRepository>(repository), clock);
}

export async function storeSubwayTimetablesFixture(content: MongoDb, meta: { by: string; now: Date }): Promise<void> {
  const { loadCatalog } = require("../../../scripts/lib/datasets/catalog");
  const { checkParts } = require("../../../scripts/lib/datasets/checks");
  const parts = require("../../../scripts/lib/datasets/parts");
  const catalog = loadCatalog((relativePath: string) => require(path.join(__dirname, "../../../src", relativePath)));
  const files = subwayTimetableFixtureFiles().map(({ file, table }) => ({ file, data: table }));
  const checked = checkParts(catalog, "subway-timetables", files, {});
  if (checked.issues.length > 0) throw new Error(`the subway-timetables fixture fails its push checks: ${JSON.stringify(checked.issues)}`);
  const result = await parts.create(content, "subway-timetables", checked.parts, meta);
  if (!result.ok) throw new Error(`the subway-timetables fixture was not stored: ${JSON.stringify(result)}`);
}
