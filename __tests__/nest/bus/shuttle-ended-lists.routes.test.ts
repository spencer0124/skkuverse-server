/**
 * The home bus cards (GET /ui/home/transit, and /ui/home/transitlist for builds that still call it) and the stop list
 * (GET /bus/stops) over published term records (ADR 0015, D9), on the production pipeline (buildTestApp) with every
 * store in memory and the clock fixed at 12:00 KST on 2026-12-18, a day the commute card is still open.
 *
 * Nothing published: every card and every stop is listed, as before. Once a commute service's last record is past,
 * its routes leave the stop list and a stop only it served goes too, while the card stays so long as another of its
 * five services has not ended. When all five have, the commute card and the stations visible with it leave the tab,
 * and the transit list counts one card fewer. A record ahead of the date keeps all of it: a service between two
 * records has not ended. A campus service whose term has no record never ends: its card stays, and the tab's bus
 * item carries the mark that the school has not posted the timetable, while the transit list carries none.
 */
import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { BusModule } from "../../../src/bus/bus.module";
import { BusConfigModule } from "../../../src/bus/config/bus-config.module";
import { BusRegistryRepository } from "../../../src/bus/registry/bus-registry.repository";
import { BusRouteAttributesRepository } from "../../../src/bus/route-attributes/bus-route-attributes.repository";
import { BusRoutePathRepository } from "../../../src/bus/route-path/bus-route-path.repository";
import { BusScheduleModule } from "../../../src/bus/schedule/bus-schedule.module";
import { BusScheduleRepository } from "../../../src/bus/schedule/bus-schedule.repository";
import { BusScheduleContentRepository } from "../../../src/bus/schedule-content/bus-schedule-content.repository";
import { BusShuttleFactsRepository } from "../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { BusStopIndexModule } from "../../../src/bus/stop-index/bus-stop-index.module";
import { BusStopListModule } from "../../../src/bus/stop-list/bus-stop-list.module";
import { busStopList } from "../../../src/bus/stop-list/bus-stop-list.wire";
import { BusStopsModule } from "../../../src/bus/stops/bus-stops.module";
import { BusStopsRepository } from "../../../src/bus/stops/bus-stops.repository";
import { CalendarRepository } from "../../../src/calendar/calendar.repository";
import { Clock } from "../../../src/infra/clock";
import { SchedulingModule } from "../../../src/scheduling/scheduling.module";
import { UiTransitListModule } from "../../../src/ui/transit-list/ui-transit-list.module";
import { transitList, transitListMeta } from "../../../src/ui/transit-list/ui-transit-list.wire";
import { UiTransitTabModule } from "../../../src/ui/transit/tab/ui-transit-tab.module";
import { UiTransitModule } from "../../../src/ui/transit/ui-transit.module";
import { UiTransitRepository } from "../../../src/ui/transit/ui-transit.repository";
import { transitLayout } from "../../../src/ui/transit/ui-transit.wire";
import { UiModule } from "../../../src/ui/ui.module";
import { storedBusRegistryRepository } from "../../helpers/bus/bus-registry";
import { storedBusRoutePathRepository } from "../../helpers/bus/bus-route-path";
import { storedBusStopsRepository } from "../../helpers/bus/bus-stops";
import { storedRouteAttributesRepository } from "../../helpers/bus/route-attributes";
import { storedScheduleContentRepository } from "../../helpers/bus/schedule-content";
import { campusTermVersions, commuteTermVersions, storedShuttleFactsRepository } from "../../helpers/bus/shuttle-facts";
import { storedCalendarRepository } from "../../helpers/calendar/rest-days";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { FakeBusScheduleRepository } from "../../helpers/fakes/bus/bus-schedule.repository.fake";
import { FakeUiTransitRepository } from "../../helpers/fakes/ui/ui-transit.repository.fake";
import { buildTestApp } from "../../helpers/nest/build-test-app";

const DEFAULT_NOW = new Date("2026-12-18T03:00:00.000Z");
const COMMUTE_LINES = ["jeongja", "jamsil", "dogok", "gangnam-yangjae", "gwanggyo"] as const;
type CommuteLine = (typeof COMMUTE_LINES)[number];

let app: NestExpressApplication;
let now = DEFAULT_NOW;

const endedPilots = (lines: readonly CommuteLine[]) => lines.flatMap((line) => commuteTermVersions(line, { endsOn: "2026-12-10" }));

async function bootWith(...termVersions: Array<Record<string, any>>): Promise<void> {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "../ui/fixtures/transit-layout.dataset.json"), "utf8")) as Record<string, unknown>;
  delete layout._about;
  const transitLayoutStore = new FakeUiTransitRepository();
  transitLayoutStore.storeTransitLayout(layout);
  app = await buildTestApp({
    imports: [SchedulingModule, BusModule, BusStopsModule, BusScheduleModule, BusConfigModule, BusStopIndexModule, BusStopListModule, UiModule, UiTransitListModule, UiTransitModule, UiTransitTabModule],
    overrides: [
      { provide: Clock, useValue: { now: () => new Date(now) } },
      { provide: BusRegistryRepository, useValue: storedBusRegistryRepository() },
      { provide: BusRouteAttributesRepository, useValue: storedRouteAttributesRepository() },
      { provide: BusStopsRepository, useValue: storedBusStopsRepository() },
      { provide: BusRoutePathRepository, useValue: storedBusRoutePathRepository() },
      { provide: UiTransitRepository, useValue: transitLayoutStore },
      { provide: BusScheduleRepository, useValue: new FakeBusScheduleRepository() },
      { provide: BusScheduleContentRepository, useValue: storedScheduleContentRepository() },
      { provide: BusShuttleFactsRepository, useValue: storedShuttleFactsRepository(...termVersions) },
      { provide: CalendarRepository, useValue: storedCalendarRepository() },
    ],
    role: "api",
  });
}

afterEach(async () => {
  now = DEFAULT_NOW;
  await app.close();
});

async function listsOf() {
  const http = app.getHttpServer();
  const [tab, list, stops] = await Promise.all([request(http).get("/ui/home/transit"), request(http).get("/ui/home/transitlist"), request(http).get("/bus/stops")]);
  expect([tab.status, list.status, stops.status]).toEqual([200, 200, 200]);
  expectWire(transitLayout, tab.body.data);
  expectWire(transitList, list.body.data);
  const listMeta: Record<string, unknown> = { ...list.body.meta };
  delete listMeta.lang;
  expectWire(transitListMeta, listMeta);
  expectWire(busStopList, stops.body.data);
  return {
    tabItemIds: (tab.body.data.sections as Array<{ items: Array<{ id: string }> }>).flatMap((section) => section.items.map((item) => item.id)),
    tabBusMarks: Object.fromEntries(
      (tab.body.data.sections as Array<{ items: Array<{ kind: string; groupId?: string; mark?: string | null }> }>).flatMap((section) =>
        section.items.flatMap((item) => (item.kind === "bus" ? [[item.groupId!, item.mark ?? null] as const] : [])),
      ),
    ) as Record<string, string | null>,
    cardGroupIds: (list.body.data as Array<{ groupId: string }>).map((card) => card.groupId),
    busListCount: list.body.meta.busListCount as number,
    stopIds: (stops.body.data.stops as Array<{ id: string }>).map((stop) => stop.id),
    stopServiceIds: new Set((stops.body.data.stops as Array<{ routes: Array<{ kind: string; serviceId?: string }> }>).flatMap((stop) => stop.routes.flatMap((route) => (route.kind === "timetable" ? [route.serviceId] : [])))),
  };
}

describe("GET /ui/home/transit, /ui/home/transitlist and /bus/stops with no published subject", () => {
  it("lists the commute card, its stations and every commute stop", async () => {
    // Arrange
    await bootWith();

    // Act
    const lists = await listsOf();

    // Assert
    expect(lists.tabItemIds).toEqual(expect.arrayContaining(["bus:commute", "group:commute-stations"]));
    expect(lists.cardGroupIds).toContain("commute");
    expect(lists.stopIds).toContain("jeongja-exit3");
    expect([...lists.stopServiceIds]).toEqual(expect.arrayContaining(COMMUTE_LINES.map((line) => `commute-${line}`)));
  });
});

describe("GET /bus/stops once one commute service has ended", () => {
  it("leaves out its routes and a stop only it served, and keeps the card and every other service", async () => {
    // Arrange
    await bootWith(...endedPilots(["jeongja"]));

    // Act
    const lists = await listsOf();

    // Assert
    expect(lists.stopServiceIds.has("commute-jeongja")).toBe(false);
    expect(lists.stopServiceIds.has("commute-jamsil")).toBe(true);
    expect(lists.stopIds).not.toContain("jeongja-exit3");
    expect(lists.stopIds).toContain("jamsil-exit4");
    expect(lists.tabItemIds).toContain("bus:commute");
    expect(lists.cardGroupIds).toContain("commute");
  });
});

describe("GET /ui/home/transit and /ui/home/transitlist once every commute service has ended", () => {
  it("leaves out the commute card and its stations, counts one card fewer, and keeps the other cards and stops", async () => {
    // Arrange
    await bootWith();
    const before = await listsOf();
    await app.close();
    await bootWith(...endedPilots(COMMUTE_LINES));

    // Act
    const lists = await listsOf();

    // Assert
    expect(lists.tabItemIds).not.toContain("bus:commute");
    expect(lists.tabItemIds).not.toContain("group:commute-stations");
    expect(lists.tabItemIds).toEqual(expect.arrayContaining(["bus:campus", "bus:hssc"]));
    expect(lists.cardGroupIds).not.toContain("commute");
    expect(lists.cardGroupIds).toEqual(before.cardGroupIds.filter((groupId) => groupId !== "commute"));
    expect(lists.busListCount).toBe(before.busListCount - 1);
    expect([...lists.stopServiceIds].filter((serviceId) => serviceId!.startsWith("commute-"))).toEqual([]);
    expect(lists.stopIds).toContain("nsc-n-center");
  });
});

describe("GET /ui/home/transit, /ui/home/transitlist and /bus/stops while a record lies ahead", () => {
  it("keeps the card, its stations and every commute stop for services between two records", async () => {
    // Arrange
    await bootWith(...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line, { endsOn: "2026-12-10", nextStartsOn: "2027-03-02" })));

    // Act
    const lists = await listsOf();

    // Assert
    expect(lists.tabItemIds).toEqual(expect.arrayContaining(["bus:commute", "group:commute-stations"]));
    expect(lists.cardGroupIds).toContain("commute");
    expect(lists.stopIds).toContain("jeongja-exit3");
    expect(lists.stopServiceIds.has("commute-jeongja")).toBe(true);
  });
});

describe("GET /ui/home/transit and /ui/home/transitlist for a campus term the school has not posted", () => {
  it("keeps the campus card and marks its bus item, marking no other, and adds nothing to the transit list", async () => {
    // Arrange
    now = new Date("2026-12-21T01:00:00.000Z");
    await bootWith(...campusTermVersions());

    // Act
    const lists = await listsOf();

    // Assert
    expect(lists.tabBusMarks).toEqual({ campus: "시간표 공지 전", hssc: null, jongro02: null, jongro07: null, jongro08: null });
    expect(lists.cardGroupIds).toContain("campus");
  });

  it("marks no bus item while the term has a record", async () => {
    // Arrange
    await bootWith(...campusTermVersions());

    // Act
    const lists = await listsOf();

    // Assert
    expect(Object.values(lists.tabBusMarks).every((mark) => mark === null)).toBe(true);
  });
});
