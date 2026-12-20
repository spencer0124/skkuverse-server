/**
 * The shuttle timetable routes over published term records (ADR 0015, D9; umbrella ADR 0015, D4), on the production
 * pipeline (buildTestApp) with every store faked in memory and the clock fixed at 10:00 KST on Monday 2026-12-21,
 * the first weekday of the 2026 winter vacation by the default rule (no crawled year is stored).
 *
 * A subject with no term record serves its stored patterns as before, and an override entry stored without an index
 * numbered by its position. Once a subject publishes, its services' days resolve from its records: an override first,
 * then a rest day, then the record of the date's own term, never another term's. Each day states one `display`. A
 * continuous service (the campus shuttles) whose term has no record is `notPosted` on its usual weekdays: no run, one
 * notice that names the term and links the page the school posts on. A fixed-term service (the commute shuttles) is
 * `upcoming` before its record's dates, with the runs and a notice with the start date, and `ended` after them, with
 * no run; its smart view stays active, since the ended state is a day. A term no version of which reads answers 503
 * for its own dates only, and a subject whose versions cannot say their term answers 503 throughout, never the stored
 * patterns. Each service's notices are revision 1 of `bus-service-notices`.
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
import { campusTermVersions, commuteTermVersions, shuttleTermVersion, storedShuttleFactsRepository } from "../../helpers/bus/shuttle-facts";
import { storedCalendarRepository } from "../../helpers/calendar/rest-days";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBusEtaRepository } from "../../helpers/fakes/bus/bus-eta.repository.fake";
import { FakeBusScheduleRepository } from "../../helpers/fakes/bus/bus-schedule.repository.fake";
import type { FakeBusShuttleFactsRepository } from "../../helpers/fakes/bus/bus-shuttle-facts.repository.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const NOW = new Date("2026-12-21T01:00:00Z");
const LIVE_TRAFFIC = { style: "ai", text: "도착 시간은 실시간 교통 상황을 반영해요", source: "service" };
const NOT_POSTED = {
  style: "info",
  text: "학교에서 아직 2026년 동계방학 시간표를 공지하지 않았어요",
  source: "service",
  link: { actionType: "external", actionValue: "https://www.skku.edu/skku/campus/support/welfare_12.do" },
};
const NOT_POSTED_DAY = (date: string, dayOfWeek: number) => ({ date, dayOfWeek, display: "notPosted", label: null, notices: [NOT_POSTED], schedule: [] });
const STORED_ENTRY = { index: 1, time: "09:55", routeType: "regular", busCount: 1, notes: null, stopTimes: ["09:55", null] };

let app: NestExpressApplication;
let timetable: FakeBusScheduleRepository;

async function bootApp(termVersions: FakeBusShuttleFactsRepository): Promise<void> {
  timetable = new FakeBusScheduleRepository();
  timetable.patterns = [{ serviceId: "campus-inja", patternId: "weekday", days: [1, 2, 3, 4, 5], entries: [STORED_ENTRY] }];
  app = await buildTestApp({
    imports: [SchedulingModule, BusModule, BusStopsModule, BusScheduleModule, BusEtaModule, BusEtaSmartModule],
    overrides: [
      { provide: BusScheduleRepository, useValue: timetable },
      { provide: BusScheduleContentRepository, useValue: storedScheduleContentRepository() },
      { provide: BusShuttleFactsRepository, useValue: termVersions },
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
const entry = (index: number, time: string, routeType = "regular", busCount = 1) => ({ index, time, routeType, busCount, notes: null, stopTimes: [time, null] });

afterEach(async () => {
  await app.close();
});

describe("GET /bus/schedule/data/:serviceId/week while the subject has no term record", () => {
  it("serves the stored pattern and an override as before", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository());
    timetable.overrides = [{ serviceId: "campus-inja", date: "2026-12-22", type: "replace", label: "방학", notices: [], entries: [{ time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] }] }];

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/campus-inja/week?from=2026-12-21");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-21"]).toEqual({ date: "2026-12-21", dayOfWeek: 1, display: "schedule", label: null, notices: [LIVE_TRAFFIC], schedule: [STORED_ENTRY] });
    expect(days["2026-12-22"].schedule).toEqual([{ index: 1, time: "10:00", routeType: "regular", busCount: 1, notes: null, stopTimes: ["10:00", null] }]);
  });
});

describe("GET /bus/schedule/data/:serviceId/week over published term records", () => {
  it("serves the record of each date's own term, and never the stored pattern", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...campusTermVersions()));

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

  it("states a term the school has not posted as notPosted on each usual weekday, with its notice and link, and no earlier term's runs", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...campusTermVersions()));

    // Act
    const res = await weekOf("campus-inja", "2026-12-21");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, WEEK_CACHE_CONTROL]);
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-21"]).toEqual(NOT_POSTED_DAY("2026-12-21", 1));
    expect(days["2026-12-24"]).toEqual(NOT_POSTED_DAY("2026-12-24", 4));
    expect(days["2026-12-25"]).toEqual({ date: "2026-12-25", dayOfWeek: 5, display: "noService", label: "기독탄신일", notices: [], schedule: [] });
    expect([days["2026-12-26"].display, days["2026-12-27"].display]).toEqual(["hidden", "hidden"]);
  });

  it("lets an override win over a term the school has not posted", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...campusTermVersions()));
    const notice = { style: "info", text: "방학 특별 운행" };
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
      schedule: [entry(1, "10:00")],
    });
  });

  it("states a commute service's term before its dates as upcoming, with the runs and the start date, and after them as ended", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" })));

    // Act
    const upcoming = await weekOf("commute-jeongja", "2026-12-21");
    const ended = await weekOf("commute-jeongja", "2026-12-14");

    // Assert
    expectWire(scheduleWeek, upcoming.body.data);
    const monday = daysByDate(upcoming.body.data.days)["2026-12-21"];
    expect(monday).toMatchObject({ display: "upcoming", label: null });
    expect(monday.notices.at(-1)).toEqual({ style: "info", text: "3/2(화)부터 운행", source: "service" });
    expect(monday.schedule[0]).toMatchObject({ index: 1, time: "07:45" });
    const friday = daysByDate(ended.body.data.days)["2026-12-18"];
    expect(friday).toMatchObject({ display: "schedule", label: null });
    expect(daysByDate(ended.body.data.days)["2026-12-14"]).toMatchObject({ display: "schedule" });
    expect(upcoming.body.data.days.some((day: Record<string, any>) => day.display === "ended")).toBe(false);
  });

  it("states a commute service after its last record as ended on every day, with the ended notice and no run", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...commuteTermVersions("jeongja")));

    // Act
    const res = await weekOf("commute-jeongja", "2026-12-21");

    // Assert
    expectWire(scheduleWeek, res.body.data);
    const days = daysByDate(res.body.data.days);
    expect(days["2026-12-21"]).toEqual({ date: "2026-12-21", dayOfWeek: 1, display: "ended", label: null, notices: [{ style: "info", text: "운행이 종료되었습니다", source: "service" }], schedule: [] });
    expect(days["2026-12-27"]).toMatchObject({ display: "ended", schedule: [] });
  });

  it("answers 503 BUS_SCHEDULE_UNAVAILABLE for the dates of a term no version of which reads, and serves a week of another term", async () => {
    // Arrange
    const [summer, semester2] = campusTermVersions();
    semester2!.facts.services[0].timetable[0].runs[0].time = "25:00";
    await bootApp(storedShuttleFactsRepository(summer!, semester2!));

    // Act
    const refused = await weekOf("campus-inja", "2026-12-14");
    const served = await weekOf("campus-inja", "2026-12-21");

    // Assert
    expect(refused.status).toBe(503);
    expect(refused.body).toEqual({ error: { code: "BUS_SCHEDULE_UNAVAILABLE", message: "The shuttle schedules are unavailable" } });
    expect(served.status).toBe(200);
    expect(daysByDate(served.body.data.days)["2026-12-21"].display).toBe("notPosted");
  });

  it("answers 503 BUS_SCHEDULE_UNAVAILABLE when a version of the subject cannot say its term, never the stored pattern", async () => {
    // Arrange
    const unreadable = { ...shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), version: "1" };
    await bootApp(storedShuttleFactsRepository(unreadable));

    // Act
    const res = await weekOf("campus-inja", "2026-12-21");

    // Assert
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ error: { code: "BUS_SCHEDULE_UNAVAILABLE", message: "The shuttle schedules are unavailable" } });
  });
});

describe("GET /bus/schedule/data/:serviceId/smart over published term records", () => {
  it("opens a continuous service's term the school has not posted on today, active, with the notPosted day", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...campusTermVersions()));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/campus-jain/smart");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, SMART_CACHE_CONTROL]);
    expectWire(smartSchedule, res.body.data);
    expect(res.body.data).toMatchObject({ status: "active", selectedDate: "2026-12-21" });
    expect(res.body.data).not.toHaveProperty("message");
    expect(res.body.data.days[0]).toEqual(NOT_POSTED_DAY("2026-12-21", 1));
    expect(res.body.data.days.every((day: Record<string, any>) => day.display !== "hidden")).toBe(true);
  });

  it("opens a commute service past its last record on today, active, with the ended day and no message", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...commuteTermVersions("jeongja")));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart");

    // Assert
    expect([res.status, res.headers["cache-control"]]).toEqual([200, SMART_CACHE_CONTROL]);
    expectWire(smartSchedule, res.body.data);
    expect(res.body.data).toMatchObject({ serviceId: "commute-jeongja", status: "active", selectedDate: "2026-12-21" });
    expect(res.body.data).not.toHaveProperty("message");
    expect(res.body.data.days[0]).toMatchObject({ display: "ended", schedule: [], notices: [{ text: "운행이 종료되었습니다" }] });
  });

  it("opens a commute service whose next record lies ahead on today, active, with its runs and the start date", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" })));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart");

    // Assert
    expect(res.status).toBe(200);
    expectWire(smartSchedule, res.body.data);
    expect(res.body.data).toMatchObject({ status: "active", selectedDate: "2026-12-21" });
    expect(res.body.data.days[0].display).toBe("upcoming");
    expect(res.body.data.days[0].schedule[0]).toMatchObject({ index: 1, time: "07:45" });
    expect(res.body.data.days[0].notices.at(-1)).toEqual({ style: "info", text: "3/2(화)부터 운행", source: "service" });
  });

  it("keeps the preparing message for a service that has not published and has no stored timetable", async () => {
    // Arrange
    await bootApp(storedShuttleFactsRepository(...campusTermVersions()));

    // Act
    const res = await request(app.getHttpServer()).get("/bus/schedule/data/commute-jeongja/smart");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "noData", message: "시간표 정보를 준비 중입니다" });
  });
});
