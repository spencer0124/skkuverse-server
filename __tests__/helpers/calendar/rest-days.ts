import fs from "fs";
import path from "path";
import type { CalendarRepository } from "../../../src/calendar/calendar.repository";
import { CalendarService } from "../../../src/calendar/calendar.service";
import type { Clock } from "../../../src/infra/clock";
import { FakeCalendarRepository } from "../fakes/calendar/calendar.repository.fake";
import { FakeCalendarService } from "../fakes/calendar/calendar.service.fake";
import { asReal } from "../fakes/public-of";

const FIXTURES = path.join(__dirname, "../../nest/calendar/fixtures");

export function restDaysFixture(): Record<string, string> {
  const data = JSON.parse(fs.readFileSync(path.join(FIXTURES, "skku-rest-days.dataset.json"), "utf8")) as Record<string, string>;
  delete data._about;
  return data;
}

export function storedCalendarRepository(): FakeCalendarRepository {
  const repository = new FakeCalendarRepository();
  repository.storeRestDays(restDaysFixture());
  return repository;
}

export function storedCalendarService(clock: Clock, repository = storedCalendarRepository()): CalendarService {
  return new CalendarService(asReal<CalendarRepository>(repository), clock);
}

export function scriptedCalendarService(): FakeCalendarService {
  const calendar = new FakeCalendarService();
  calendar.restDayLabels = restDaysFixture();
  return calendar;
}
