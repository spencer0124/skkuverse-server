import { BusScheduleNotPostedService } from "../../../src/bus/schedule-not-posted/bus-schedule-not-posted.service";
import type { Clock } from "../../../src/infra/clock";
import { storedBusScheduleService } from "./bus-schedule-ended";

export function storedBusScheduleNotPostedService(clock: Clock, ...termVersions: Array<Record<string, any>>): BusScheduleNotPostedService {
  return new BusScheduleNotPostedService(storedBusScheduleService(clock, ...termVersions));
}
