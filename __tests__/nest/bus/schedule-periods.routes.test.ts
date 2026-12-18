/**
 * The shuttle timetable routes over published shuttle facts (ADR 0015, D9; umbrella ADR 0015, D4), on the production
 * pipeline (buildTestApp) with every store faked in memory and the clock fixed at 10:00 KST on Monday 2026-12-21,
 * the first weekday of the 2026 winter vacation by the default rule (no crawled year is stored).
 *
 * A subject with no published revision serves its stored patterns as before, each run now stating `basis: "posted"`,
 * and an override entry stored without an index numbered by its position.
 * Once a subject publishes, its services' days resolve from its record: an override first, then a rest day, then the
 * period that covers the date, with each run posted; a date whose academic period the record does not hold is served
 * from the most recent earlier period of its kind, each run `basis: "previous"` with the source period in its
 * `notes`, and the day carries the notice that the school has not posted this period's timetable. A service past its
 * last period answers the smart view's noData with the ended message instead of the preparing one, and a subject
 * whose every revision is refused answers 503 rather than its stored patterns. Each service's notices are revision 1
 * of `bus-service-notices`.
 */
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { BusModule } from "../../../src/bus/bus.module";
import { BusEtaModule } from "../../../src/bus/eta/bus-eta.module";
import { BusEtaRepository } from "../../../src/bus/eta/bus-eta.repository";
import { BusEtaSmartModule } from "../../../src/bus/eta/smart/bus-eta-smart.module";
import { BusRoutePathRepository } from "../../../src/bus/route-path/bus-route-path.repository";
import { BusScheduleModule } from "../../../src/bus/schedule/bus-schedule.module";
import { BusScheduleRepository } from "../../../src/bus/schedule/bus-schedule.repository";
import { scheduleWeek, smartSchedule } from "../../../src/bus/schedule/bus-schedule.wire";
import { BusScheduleContentRepository } from "../../../src/bus/schedule-content/bus-schedule-content.repository";
import { BusShuttleFactsRepository } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { BusStopsModule } from "../../../src/bus/stops/bus-stops.module";
import { BusStopsRepository } from "../../../src/bus/stops/bus-stops.repository";
import { CalendarRepository } from "../../../src/calendar/calendar.repository";
import { Clock } from "../../../src/infra/clock";
import { SchedulingModule } from "../../../src/scheduling/scheduling.module";
import { storedBusRoutePathRepository } from "../../helpers/bus/bus-route-path";
import { storedBusStopsRepository } from "../../helpers/bus/bus-stops";
import { storedScheduleContentRepository } from "../../helpers/bus/schedule-content";
import { shuttleRevision, storedShuttleFactsRepository } from "../../helpers/bus/shuttle-facts";
import { storedCalendarRepository } from "../../helpers/calendar/rest-days";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBusEtaRepository } from "../../helpers/fakes/bus/bus-eta.repository.fake";
import { FakeBusScheduleRepository } from "../../helpers/fakes/bus/bus-schedule.repository.fake";
import type { FakeBusShuttleFactsRepository } from "../../helpers/fakes/bus/bus-shuttle-facts.repository.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOW = new Date("2026-12-21T01:00:00Z");
const LIVE_TRAFFIC = { style: "ai", text: "도착 시간은 실시간 교통 상황을 반영해요", source: "service" };
const NOT_POSTED = { style: "info", text: "학교에서 아직 이번 방학 시간표를 공지하지 않았어요", source: "service" };
const STORED_ENTRY = { index: 1, time: "09:55", routeType: "regular", busCount: 1, notes: null, stopTimes: ["09:55", null] };

let app: NestExpressApplication;
let timetable: FakeBusScheduleRepository;

async function bootApp(revisions: FakeBusShuttleFactsRepository): Promise<void> {
  timetable = new FakeBusScheduleRepository();
  timetable.patterns = [{ serviceId: "campus-inja", patternId: "weekday", days: [1, 2, 3, 4, 5], entries: [STORED_ENTRY] }];
  app = await buildTestApp({
    imports: [SchedulingModule, BusModule, BusStopsModule, BusScheduleModule, BusEtaModule, BusEtaSmartModule],
    overrides: [
      { provide: BusScheduleRepository, useValue: timetable },
      { provide: BusScheduleContentRepository, useValue: storedScheduleContentRepository() },
      { provide: BusShuttleFactsRepository, useValue: revisions },
      { provide: BusEtaRepository, useValue: new FakeBusEtaRepository() },
      { provide: BusStopsRepository, useValue: storedBusStopsRepository() },
      { provide: BusRoutePathRepository, useValue: storedBusRoutePathRepository() },
      { provide: CalendarRepository, useValue: storedCalendarRepository() },
      { provide: Clock, useValue: { now: () => new Date(NOW) } },
    ],
    role: "api",
  });
}

const WEEK_CACHE_CONTROL = "public, max-age=300";
// WHY: both shuttle kinds carry estimates, so their smart views keep the estimates' shorter max-age.
const SMART_CACHE_CONTROL = "private, max-age=60";
const weekOf = (serviceId: string, from: string) => request(app.getHttpServer()).get(`/bus/schedule/data/${serviceId}/week?from=${from}`);
const daysByDate = (days: Array<Record<string, any>>) => Object.fromEntries(days.map((day) => [day.date, day]));
const entry = (index: number, time: string, routeType = "regular", busCount = 1) => ({ index, time, routeType, busCount, notes: null, stopTimes: [time, null], basis: "posted" });

afterEach(async () => {
  await app.close();
});

describe("GET /bus/schedule/data/:serviceId/week while the subject has no published revision", () => {
  it("serves the stored pattern and an override as before, each run posted", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository());
    timetable.overrides = [{ serviceId: "campus-inja", date: "2026-12-22", type: "replace", label: "방학", notices: [], entries: [{ time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] }] }];

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/campus-inja/week?from=2026-12-21");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-21"]).toEqual({ date: "2026-12-21", dayOfWeek: 1, display: "schedule", label: null, notices: [LIVE_TRAFFIC], schedule: [{ ...STORED_ENTRY, basis: "posted" }] });
    expect(days["2026-12-22"].schedule).toEqual([{ index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null], basis: "posted" }]);
  });
});

describe("GET /bus/schedule/data/:serviceId/week over a published revision", () => {
  it("serves the period that covers each date, each run posted, and never the stored pattern", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.campus")));

    // Act
    const res = await weekOf("campus-inja", "2026-12-14");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-14"]).toEqual({
      date: "2026-12-14",
      dayOfWeek: 1,
      display: "schedule",
      label: null,
      notices: [LIVE_TRAFFIC],
      schedule: ["07:00", "10:00", "12:00", "13:30", "15:00", "16:30", "18:15"].map((time, i) => entry(i + 1, time)),
    });
    expect(days["2026-12-18"].schedule.slice(0, 3)).toEqual([entry(1, "08:00"), entry(2, "08:00", "hakbu", 2), entry(3, "08:20", "hakbu")]);
    expect([days["2026-12-19"].display, days["2026-12-19"].schedule]).toEqual(["hidden", []]);
  });

  it("serves last vacation's runs on a vacation the school has not posted, as previous, with the notice", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.campus")));

    // Act
    const res = await weekOf("campus-inja", "2026-12-21");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-21"]).toEqual({
      date: "2026-12-21",
      dayOfWeek: 1,
      display: "schedule",
      label: null,
      notices: [LIVE_TRAFFIC, NOT_POSTED],
      schedule: [{ index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: "지난 방학 시간표", stopTimes: ["10:00", null], basis: "previous" }],
    });
    expect(days["2026-12-25"]).toEqual({ date: "2026-12-25", dayOfWeek: 5, display: "noService", label: "기독탄신일", notices: [], schedule: [] });
  });

  it("lets an override win over the published period", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.campus")));
    const notice = { style: "info", text: "지난 방학 시간표로 보여드려요" };
    timetable.overrides = [{ serviceId: "campus-inja", date: "2026-12-22", type: "replace", label: "방학", notices: [notice], entries: [{ time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] }] }];

    // Act
    const res = await weekOf("campus-inja", "2026-12-21");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expect(daysByDate(res.body.data.days)["2026-12-22"]).toEqual({
      date: "2026-12-22",
      dayOfWeek: 2,
      display: "schedule",
      label: "방학",
      notices: [LIVE_TRAFFIC, { ...notice, source: "override" }],
      schedule: [{ index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null], basis: "posted" }],
    });
  });

  it("answers 503 BUS_SCHEDULE_UNAVAILABLE when every revision of the subject is refused, never the stored pattern", async () => {
    // Arrange
    const refused = shuttleRevision("shuttle.campus");
    refused.facts.periods[0].timetables[0].patterns[0].runs[0].time = "25:00";
    await bootApp(storedShuttleFactsRepository(refused));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/campus-inja/week?from=2026-12-21");

    // Assert
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: { code: "BUS_SCHEDULE_UNAVAILABLE", message: "The shuttle schedules are unavailable" } });
  });
});

describe("GET /bus/schedule/data/:serviceId/smart over a published revision", () => {
  it("opens on today's previous runs", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.campus")));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/campus-jain/smart");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, SMART_CACHE_CONTROL]);
    expectWire(smartSchedule, res.body.data);
    expect(res.body.data).toMatchObject({ status: "active", selectedDate: "2026-12-21" });
    expect(res.body.data.days[0]).toMatchObject({
      notices: [LIVE_TRAFFIC, NOT_POSTED],
      schedule: [{ index: 1, time: "13:30", notes: "지난 방학 시간표", basis: "previous" }],
    });
  });

  it.each([
    ["ko", "운행이 종료되었습니다"],
    ["en", "This service has ended"],
  ])("answers a service past its last period noData with the ended message in %s", async (lang, message) => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.commute-jeongja")));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart").set("Accept-Language", lang);

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, SMART_CACHE_CONTROL]);
    expectWire(smartSchedule, res.body.data);
    expect(res.body.data).toEqual({ serviceId: "commute-jeongja", status: "noData", from: null, selectedDate: null, days: [], message });
  });

  it("answers a service whose next period lies ahead with the preparing message", async () => {
    // Arrange
    const ahead = shuttleRevision("shuttle.commute-jeongja");
    ahead.facts.periods[0].period = { type: "dated", start: "2027-03-02", end: "2027-06-19" };
    await bootApp(storedShuttleFactsRepository(ahead));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "noData", message: "시간표 정보를 준비 중입니다" });
  });

  it("keeps the preparing message for a service that has not published", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(shuttleRevision("shuttle.campus")));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "noData", message: "시간표 정보를 준비 중입니다" });
  });
});
