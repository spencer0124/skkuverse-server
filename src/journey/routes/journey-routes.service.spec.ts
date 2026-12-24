jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import { journeyRoutesFixture } from "../../../__tests__/helpers/journey/journey-routes";
import { FakeJourneyDeparturesService } from "../../../__tests__/helpers/fakes/journey/journey-departures.service.fake";
import { FakeJourneyPlacesService } from "../../../__tests__/helpers/fakes/journey/journey-places.service.fake";
import { FakeJourneyRepository } from "../../../__tests__/helpers/fakes/journey/journey.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import logger from "../../infra/logger";
import type { StopCall } from "../../shared/call.types";
import type { DepartureBoard } from "../../shared/departure.types";
import type { JourneyDeparturesService } from "../departures/journey-departures.service";
import type { JourneyRepository } from "../journey.repository";
import type { JourneyPlacesService } from "../places/journey-places.service";
import { JourneyRoutesService } from "./journey-routes.service";

const kst = (time: string) => new Date(`2026-10-20T${time}:00+09:00`);
const NOW = kst("14:10");

function call(time: string): StopCall {
  return {
    status: "scheduled",
    ...{ expectedArrivalAt: null, expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: kst(time) },
    basis: "timetable",
    ...{ stopsAway: null, runId: `run-${time}`, vehicleId: null, headsign: null, isFirstRun: false, isLastRun: false, isExpress: null, providerText: null },
  };
}

const boardOf = (...times: string[]): DepartureBoard => ({
  departures: times.map((time) => ({ lineId: "x", board: call(time), alight: null, observedAt: null })),
  vehicles: {},
  continuation: { kind: "listed" },
  nextServiceAt: null,
});

function setup(now = NOW) {
  const repository = new FakeJourneyRepository();
  repository.storeRoutes(journeyRoutesFixture());
  const departures = new FakeJourneyDeparturesService();
  departures.boards.set("campus-inja", boardOf("14:30", "15:00"));
  departures.boards.set("campus-jain", boardOf("14:30"));
  const places = new FakeJourneyPlacesService();
  const service = new JourneyRoutesService(asReal<JourneyRepository>(repository), asReal<JourneyDeparturesService>(departures), asReal<JourneyPlacesService>(places), { now: () => now });
  return { service, repository, departures, places };
}

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("JourneyRoutesService.listRoutes", () => {
  it("serves every stored route in data order, with serverNow", async () => {
    const { service } = setup();

    const served = await service.listRoutes("ko");

    expect(served.meta).toEqual({ serverNow: "2026-10-20T14:10:00+09:00" });
    expect(served.data.routes.map((route) => [route.id, route.from.name, route.options.map((option) => option.status)])).toEqual([
      ["hssc-to-nsc", "1 (ko)", ["running"]],
      ["nsc-to-hssc", "7 (ko)", ["running"]],
    ]);
  });

  it("plans a route once per language within five seconds, and another language apart", async () => {
    const { service, departures } = setup();

    await Promise.all([service.listRoutes("ko"), service.listRoutes("ko")]);
    await service.listRoutes("en");

    expect(departures.queries.map(({ query }) => `${query.lineId} ${query.lang}`)).toEqual(["campus-inja ko", "campus-jain ko", "campus-inja en", "campus-jain en"]);
  });

  it("plans a route again once five seconds have passed", async () => {
    jest.useFakeTimers({ now: NOW });
    const { service, departures } = setup();
    await service.listRoutes("ko");
    jest.setSystemTime(NOW.getTime() + 4_999);
    await service.listRoutes("ko");
    const readsWithinFiveSeconds = departures.queries.length;

    jest.setSystemTime(NOW.getTime() + 5_000);
    await service.listRoutes("ko");

    expect([readsWithinFiveSeconds, departures.queries.length]).toEqual([2, 4]);
  });

  it("reads one board per line and stop pair, shared by the options that ride it, over the next three hours", async () => {
    const { service, repository, departures } = setup();
    const data = journeyRoutesFixture();
    data.routes[0].options.push({ ...structuredClone(data.routes[0].options[0]), id: "inja-again" });
    repository.storeRoutes(data);

    const served = await service.listRoutes("ko");

    expect(served.data.routes[0]!.options.map((option) => option.id)).toEqual(["inja", "inja-again"]);
    expect(departures.queries.filter(({ query }) => query.lineId === "campus-inja").map(({ source, query }) => [source, query.boardStopId, query.alightStopId, query.from, query.until])).toEqual([
      ["busTimetable", "hssc-bus-lot", "nsc-n-center", NOW, kst("17:10")],
    ]);
  });

  it("serves the options of a failing door as unavailable, the others planned, and logs it once", async () => {
    const { service, departures } = setup();
    departures.failWith.set("campus-jain", new Error("bus-stops unavailable"));

    const served = await service.listRoutes("ko");

    expect(served.data.routes.map((route) => route.options.map((option) => [option.status, option.reason]))).toEqual([[["running", null]], [["notRunning", "unavailable"]]]);
    expect(jest.mocked(logger.error).mock.calls.map(([fields]) => (fields as { event: string }).event)).toEqual(["journey.departures.unavailable"]);
  });

  it("leaves out a route whose end no catalog resolves, and serves an option citing an unresolved stop as unavailable", async () => {
    const { service, places } = setup();
    places.unresolved.add("skku_building:7");
    places.unresolved.add("bus_stop:hssc-600th");

    const served = await service.listRoutes("ko");

    expect(served.data.routes).toEqual([]);
    expect(jest.mocked(logger.warn).mock.calls.map(([fields]) => (fields as { ref: string }).ref)).toEqual(expect.arrayContaining(["skku_building:7"]));
  });

  it("orders a route's options by arrival, the later one in data order last", async () => {
    const { service, repository, departures } = setup();
    const data = journeyRoutesFixture();
    const late = structuredClone(data.routes[0].options[0]);
    late.id = "inja-late";
    late.legs[1].line = "inja-late";
    data.lines.push({ ...data.lines[0], id: "inja-late", sourceLineId: "campus-inja-late" });
    data.routes[0].options.unshift(late);
    repository.storeRoutes(data);
    departures.boards.set("campus-inja-late", boardOf("16:00"));

    const served = await service.listRoutes("ko");

    expect(served.data.routes[0]!.options.map((option) => [option.id, option.arriveAt])).toEqual([
      ["inja", "2026-10-20T15:56:00+09:00"],
      ["inja-late", "2026-10-20T17:26:00+09:00"],
    ]);
  });

  describe("ride minutes by the day a ride boards", () => {
    function setupBanded(now: Date) {
      const context = setup(now);
      const data = journeyRoutesFixture();
      const option = data.routes[0].options[0];
      option.legs[1].rideMinutesBands = { weekday: [{ from: "00:00", minutes: 90 }], weekend: [{ from: "00:00", minutes: 70 }] };
      const again = { ...structuredClone(option), id: "inja-again" };
      again.legs[1].line = "inja-again";
      data.lines.push({ ...data.lines[0], id: "inja-again", sourceLineId: "campus-inja-again" });
      data.routes[0].options.push(again);
      context.repository.storeRoutes(data);
      const boarding = (instant: string): DepartureBoard => ({ ...boardOf(), departures: [{ lineId: "x", board: { ...call("00:00"), scheduledDepartureAt: new Date(instant) }, alight: null, observedAt: null }] });
      context.departures.boards.set("campus-inja", boarding("2026-10-20T23:50:00+09:00"));
      context.departures.boards.set("campus-inja-again", boarding("2026-10-21T00:10:00+09:00"));
      const rideMinutes = async (): Promise<Record<string, number>> => {
        const served = await context.service.listRoutes("ko");
        return Object.fromEntries(served.data.routes[0]!.options.map((each) => [each.id, each.legs[1]!.durationSec / 60]));
      };
      return { ...context, rideMinutes };
    }

    const AT_23_30 = kst("23:30");

    it.each([
      ["neither day is a public holiday", [], { inja: 90, "inja-again": 90 }],
      ["today is a public holiday", ["2026-10-20"], { inja: 70, "inja-again": 90 }],
      ["tomorrow is a public holiday", ["2026-10-21"], { inja: 90, "inja-again": 70 }],
    ])("around midnight, takes each ride's minutes from the KST day it boards when %s", async (_case, publicHolidays, expected) => {
      const { departures, rideMinutes } = setupBanded(AT_23_30);
      departures.publicHolidays = new Set(publicHolidays);

      expect(await rideMinutes()).toEqual(expected);
    });

    it("asks for public holidays once per planned route, however many rides it has", async () => {
      const { departures, rideMinutes } = setupBanded(AT_23_30);

      await rideMinutes();

      expect(departures.holidayReads).toEqual([["2026-10-20", "2026-10-21"], ["2026-10-20", "2026-10-21"]]);
    });

    it("serves the weekday minutes and logs once while public holidays cannot be read", async () => {
      const { departures, rideMinutes } = setupBanded(AT_23_30);
      departures.failHolidaysWith = new Error("server selection timed out");

      expect(await rideMinutes()).toEqual({ inja: 90, "inja-again": 90 });
      expect(jest.mocked(logger.error).mock.calls.map(([fields]) => (fields as { event: string }).event)).toEqual(["journey.public_holidays.unavailable"]);
    });
  });

  it("answers 503 JOURNEY_ROUTES_UNAVAILABLE with no dataset stored", async () => {
    const { service, repository } = setup();
    repository.stored = null;

    await expect(service.listRoutes("ko")).rejects.toMatchObject({ code: "JOURNEY_ROUTES_UNAVAILABLE", httpStatus: 503 });
  });
});
