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

/** An in-memory repository holding `docs`; none means no subject has published. */
export function storedShuttleFactsRepository(...docs: StoredDoc[]): FakeBusShuttleFactsRepository {
  return new FakeBusShuttleFactsRepository().store(...docs);
}

/** A BusShuttleFactsService over `repository`; by default no subject has published. */
export function storedShuttleFactsService(clock: Clock, repository = storedShuttleFactsRepository()): BusShuttleFactsService {
  return new BusShuttleFactsService(asReal<BusShuttleFactsRepository>(repository), clock);
}
