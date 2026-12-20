import fs from "fs";
import path from "path";
import type { BusScheduleContentRepository } from "../../../src/bus/schedule-content/bus-schedule-content.repository";
import { BusScheduleContentService } from "../../../src/bus/schedule-content/bus-schedule-content.service";
import type { BusShuttleFactsService } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.service";
import type { CalendarService } from "../../../src/calendar/calendar.service";
import type { Clock } from "../../../src/infra/clock";
import { scriptedCalendarService } from "../calendar/rest-days";
import { FakeBusScheduleContentRepository } from "../fakes/bus/bus-schedule-content.repository.fake";
import { asReal } from "../fakes/public-of";
import { storedShuttleFactsService } from "./shuttle-facts";

const FIXTURES = path.join(__dirname, "../../nest/bus/fixtures");

export interface ServiceNoticesData {
  services: Record<string, { notices: Array<{ style: string; text: string }>; suspend: { from: string; until: string } | null }>;
}

export function serviceNoticesFixture(): ServiceNoticesData {
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURES, "bus-service-notices.dataset.json"), "utf8")) as ServiceNoticesData & { _about?: string };
  delete data._about;
  return data;
}

export function serviceNoticesWithSuspension(serviceId: string, suspend: { from: string; until: string }): ServiceNoticesData {
  const data = serviceNoticesFixture();
  data.services[serviceId] = { ...data.services[serviceId]!, suspend };
  return data;
}

export function serviceNoticesWithNotices(serviceId: string, notices: Array<{ style: string; text: string }>): ServiceNoticesData {
  const data = serviceNoticesFixture();
  data.services[serviceId] = { ...data.services[serviceId]!, notices };
  return data;
}

export function storedScheduleContentRepository(): FakeBusScheduleContentRepository {
  const repository = new FakeBusScheduleContentRepository();
  repository.storeServiceNotices(serviceNoticesFixture());
  return repository;
}

export function storedScheduleContentService(
  clock: Clock,
  repository = storedScheduleContentRepository(),
  calendar = asReal<CalendarService>(scriptedCalendarService()),
  shuttleFacts: BusShuttleFactsService = storedShuttleFactsService(clock),
): BusScheduleContentService {
  return new BusScheduleContentService(asReal<BusScheduleContentRepository>(repository), calendar, shuttleFacts, clock);
}
