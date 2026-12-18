/**
 * The published shuttle revisions of fixtures/shuttle-revisions.json of bus (shuttle.campus: the 2026 summer
 * vacation and second semester; shuttle.commute-jeongja: the pilot's dated period), fresh copies a test may change,
 * in-memory repositories holding them, and a BusShuttleFactsService over one.
 */
import fs from "fs";
import path from "path";
import type { BusShuttleFactsRepository } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { BusShuttleFactsService } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.service";
import type { Clock } from "../../../src/infra/clock";
import { FakeBusShuttleFactsRepository } from "../fakes/bus/bus-shuttle-facts.repository.fake";
import { asReal } from "../fakes/public-of";

type StoredDoc = Record<string, any>;

const FIXTURE = path.join(__dirname, "../../nest/bus/fixtures/shuttle-revisions.json");

/** A fresh copy of the fixture's revision of `subject`, as revision `revision`. */
export function shuttleRevision(subject: "shuttle.campus" | "shuttle.commute-jeongja", revision = 1): StoredDoc {
  const { revisions } = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as { revisions: StoredDoc[] };
  const doc = revisions.find((stored) => stored.subject === subject)!;
  return { ...doc, _id: `${subject}:${revision}`, revision };
}

/**
 * The commute pilot's revision as `line`'s subject would publish it (shuttle.commute-<line>): the same dated period
 * and runs, the service renamed. The fixture holds only Jeongja's. `endsOn` moves the period's last day, and
 * `nextStartsOn` adds a copy of it from that day to 2027-06-19, a period ahead of any date before it.
 */
export function commuteShuttleRevision(
  line: "jeongja" | "jamsil" | "dogok" | "gangnam-yangjae" | "gwanggyo",
  options: { endsOn?: string; nextStartsOn?: string } = {},
): StoredDoc {
  const doc = shuttleRevision("shuttle.commute-jeongja");
  const [subject, serviceId] = [`shuttle.commute-${line}`, `commute-${line}`];
  doc.facts.services.forEach((service: StoredDoc) => (service.id = serviceId));
  doc.facts.periods.forEach((dated: StoredDoc) => dated.timetables.forEach((timetable: StoredDoc) => (timetable.service = serviceId)));
  if (options.endsOn !== undefined) doc.facts.periods[0].period.end = options.endsOn;
  if (options.nextStartsOn !== undefined) {
    doc.facts.periods.push({ ...structuredClone(doc.facts.periods[0]), period: { type: "dated", start: options.nextStartsOn, end: "2027-06-19" } });
  }
  return { ...doc, _id: `${subject}:1`, subject };
}

/** An in-memory repository holding `docs`; none means no subject has published. */
export function storedShuttleFactsRepository(...docs: StoredDoc[]): FakeBusShuttleFactsRepository {
  return new FakeBusShuttleFactsRepository().store(...docs);
}

/** A BusShuttleFactsService over `repository`; by default no subject has published. */
export function storedShuttleFactsService(clock: Clock, repository = storedShuttleFactsRepository()): BusShuttleFactsService {
  return new BusShuttleFactsService(asReal<BusShuttleFactsRepository>(repository), clock);
}
