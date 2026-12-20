/**
 * The term versions of fixtures/shuttle-terms.json of bus (shuttle.campus: the 2026 summer vacation and second
 * semester; shuttle.commute-jeongja: the pilot, the 2026 second semester with its dates), fresh copies a test may
 * change, in-memory repositories holding them, and a BusShuttleFactsService over one.
 */
import fs from "fs";
import path from "path";
import type { AcademicPeriodName } from "../../../src/calendar/calendar.types";
import type { BusShuttleFactsRepository } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { BusShuttleFactsService } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.service";
import type { Clock } from "../../../src/infra/clock";
import { FakeBusShuttleFactsRepository } from "../fakes/bus/bus-shuttle-facts.repository.fake";
import { asReal } from "../fakes/public-of";

type StoredDoc = Record<string, any>;

const FIXTURE = path.join(__dirname, "../../nest/bus/fixtures/shuttle-terms.json");

const termKey = ({ year, kind }: AcademicPeriodName): string => `${year}-${kind}`;

function fixtureVersions(): StoredDoc[] {
  return (JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as { terms: StoredDoc[] }).terms;
}

/** A fresh copy of the fixture's version of `subject`'s `term`, as version `version`. */
export function shuttleTermVersion(subject: "shuttle.campus" | "shuttle.commute-jeongja", term: AcademicPeriodName, version = 1): StoredDoc {
  const doc = fixtureVersions().find((stored) => stored.subject === subject && termKey(stored.term) === termKey(term));
  if (doc === undefined) throw new Error(`the fixture holds no ${termKey(term)} version of ${subject}`);
  return { ...doc, _id: `${subject}:${termKey(term)}:${version}`, version };
}

/** `doc` as `term`'s version `version`, its facts as they are, with the posting's title and dates when given. */
export function asTermVersion(doc: StoredDoc, term: AcademicPeriodName, version = 1, facts: { title?: string; dates?: { start: string; end: string } | null } = {}): StoredDoc {
  return { ...structuredClone(doc), _id: `${doc.subject}:${termKey(term)}:${version}`, term, version, facts: { ...structuredClone(doc.facts), ...facts } };
}

/** The campus subject's two fixture terms, the 2026 summer vacation and the 2026 second semester. */
export function campusTermVersions(version = 1): StoredDoc[] {
  return [shuttleTermVersion("shuttle.campus", { year: 2026, kind: "summer" }, version), shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }, version)];
}

export const COMMUTE_PILOT_TERM: AcademicPeriodName = { year: 2026, kind: "semester2" };

/**
 * The commute pilot as `line`'s subject would publish it (shuttle.commute-<line>): the same term and dates, the
 * service renamed. The fixture holds only Jeongja's. `endsOn` moves the posting's last day, and `nextStartsOn` adds
 * the next posting, a copy of the pilot's runs from that day to 2027-06-19 as the 2027 first semester.
 */
export function commuteTermVersions(
  line: "jeongja" | "jamsil" | "dogok" | "gangnam-yangjae" | "gwanggyo",
  options: { endsOn?: string; nextStartsOn?: string } = {},
): StoredDoc[] {
  const pilot = shuttleTermVersion("shuttle.commute-jeongja", COMMUTE_PILOT_TERM);
  const [subject, serviceId] = [`shuttle.commute-${line}`, `commute-${line}`];
  pilot.facts.services.forEach((service: StoredDoc) => (service.id = serviceId));
  if (options.endsOn !== undefined) pilot.facts.dates.end = options.endsOn;
  const renamed = { ...pilot, _id: `${subject}:${termKey(COMMUTE_PILOT_TERM)}:1`, subject };
  if (options.nextStartsOn === undefined) return [renamed];
  const next = asTermVersion(renamed, { year: 2027, kind: "semester1" }, 1, { dates: { start: options.nextStartsOn, end: "2027-06-19" } });
  return [renamed, next];
}

/** An in-memory repository holding `docs`; none means no subject has published. */
export function storedShuttleFactsRepository(...docs: StoredDoc[]): FakeBusShuttleFactsRepository {
  return new FakeBusShuttleFactsRepository().store(...docs);
}

/** A BusShuttleFactsService over `repository`; by default no subject has published. */
export function storedShuttleFactsService(clock: Clock, repository = storedShuttleFactsRepository()): BusShuttleFactsService {
  return new BusShuttleFactsService(asReal<BusShuttleFactsRepository>(repository), clock);
}
