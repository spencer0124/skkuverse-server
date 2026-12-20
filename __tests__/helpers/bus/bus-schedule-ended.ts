/**
 * A BusScheduleService, and a BusScheduleEndedService over it, on in-memory stores: no stored timetable, revision 1 of
 * `bus-service-notices` and of `skku-rest-days`, and the shuttle facts of the term versions they are given (none: no
 * subject has published, so no service has ended).
 */
import type { BusScheduleRepository } from "../../../src/bus/schedule/bus-schedule.repository";
import { BusScheduleService } from "../../../src/bus/schedule/bus-schedule.service";
import { BusScheduleEndedService } from "../../../src/bus/schedule-ended/bus-schedule-ended.service";
import type { Clock } from "../../../src/infra/clock";
import { storedCalendarService } from "../calendar/rest-days";
import { FakeBusScheduleRepository } from "../fakes/bus/bus-schedule.repository.fake";
import { asReal } from "../fakes/public-of";
import { storedScheduleContentRepository, storedScheduleContentService } from "./schedule-content";
import { storedShuttleFactsRepository, storedShuttleFactsService } from "./shuttle-facts";

export function storedBusScheduleService(clock: Clock, ...termVersions: Array<Record<string, any>>): BusScheduleService {
  const facts = storedShuttleFactsService(clock, storedShuttleFactsRepository(...termVersions));
  const content = storedScheduleContentService(clock, storedScheduleContentRepository(), storedCalendarService(clock), facts);
  return new BusScheduleService(asReal<BusScheduleRepository>(new FakeBusScheduleRepository()), content, clock);
}

export function storedBusScheduleEndedService(clock: Clock, ...termVersions: Array<Record<string, any>>): BusScheduleEndedService {
  return new BusScheduleEndedService(storedBusScheduleService(clock, ...termVersions));
}
