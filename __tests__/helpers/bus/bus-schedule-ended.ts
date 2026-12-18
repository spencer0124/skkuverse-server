/**
 * A BusScheduleEndedService over a real BusScheduleService on in-memory stores: no stored timetable, revision 1 of
 * `bus-service-notices` and of `skku-rest-days`, and the shuttle facts of the revisions it is given (none: no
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

export function storedBusScheduleEndedService(clock: Clock, ...revisions: Array<Record<string, any>>): BusScheduleEndedService {
  const facts = storedShuttleFactsService(clock, storedShuttleFactsRepository(...revisions));
  const content = storedScheduleContentService(clock, storedScheduleContentRepository(), storedCalendarService(clock), facts);
  return new BusScheduleEndedService(new BusScheduleService(asReal<BusScheduleRepository>(new FakeBusScheduleRepository()), content, clock));
}
