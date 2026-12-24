jest.mock("../../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { FakeCalendarService } from "../../../../__tests__/helpers/fakes/calendar/calendar.service.fake";
import { storedSubwayTimetableRepository, storedSubwayTimetableService, subwayTimetablesFixture } from "../../../../__tests__/helpers/subway/timetables";
import { FakeSubwayArrivalsService } from "../../../../__tests__/helpers/fakes/subway/subway-arrivals.service.fake";
import { FakeSubwayTopologyRepository } from "../../../../__tests__/helpers/fakes/subway/subway-topology.repository.fake";
import { asReal } from "../../../../__tests__/helpers/fakes/public-of";
import { storedStationCoordsService } from "../../../../__tests__/helpers/subway/station-coords";
import { storedSubwayTopologyRepository, storedSubwayTopologyService } from "../../../../__tests__/helpers/subway/topology";
import type { Clock } from "../../../infra/clock";
import type { StopCall } from "../../../shared/call.types";
import { DepartureUnavailableError } from "../../../shared/departure.error";
import type { SubwayArrivalsService } from "../../arrivals/subway-arrivals.service";
import type { DepartureQuery } from "../../../shared/departure.types";
import { SubwayTimetableDeparturesService } from "./subway-timetable-departures.service";

const kst = (date: string, clock: string) => new Date(`${date}T${clock}+09:00`);
const HOUR_MS = 3_600_000;

function query(lineId: string, [boardStopId, alightStopId]: [string, string | null], from: Date): DepartureQuery {
  return { lineId, boardStopId, alightStopId, from, until: new Date(from.getTime() + 3 * HOUR_MS), lang: "ko" };
}

const LINE4_DOWN: [string, string] = ["S1-4-420", "KR-4-443"];
const LINE1_DOWN: [string, string] = ["KR-1-P149", "KR-1-P153"];

function setup(tables = subwayTimetablesFixture(), topology: FakeSubwayTopologyRepository = storedSubwayTopologyRepository(), clock?: Clock) {
  const holidays = new FakeCalendarService();
  const repository = storedSubwayTimetableRepository(tables);
  const arrivals = new FakeSubwayArrivalsService();
  const timetable = storedSubwayTimetableService({ repository, holidays, clock });
  const door = new SubwayTimetableDeparturesService(timetable, asReal<SubwayArrivalsService>(arrivals), storedSubwayTopologyService(topology), storedStationCoordsService());
  return { holidays, repository, arrivals, door };
}

const partKeys = (reads: readonly string[]): string[] => reads.map((partId) => partId.replace(/^subway-timetables\/|@.*$/g, ""));

describe("SubwayTimetableDeparturesService.listDepartures", () => {
  it("lists a Tuesday's 4호선 trains from 혜화 to 금정 with the weekday table's times at both platforms", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("4", LINE4_DOWN, kst("2026-10-20", "06:20:00")));

    const [first] = board.departures;
    expect(first?.board).toMatchObject({ runId: "4/2026-10-20/4517", scheduledDepartureAt: kst("2026-10-20", "06:21:30"), basis: "timetable", status: "scheduled" });
    expect(first?.alight).toMatchObject({ runId: "4/2026-10-20/4517", scheduledArrivalAt: kst("2026-10-20", "07:14:00"), basis: "timetable" });
    expect(board.departures.every((departure) => departure.lineId === "4" && departure.alight !== null)).toBe(true);
  });

  it("Live train: boards a train the board platform's station board lists live by that board's call, reading only that platform", async () => {
    const { arrivals, door } = setup();
    const live: StopCall = {
      ...{ status: "enRoute", expectedArrivalAt: kst("2026-10-20", "06:22:00"), expectedDepartureAt: null, scheduledArrivalAt: kst("2026-10-20", "06:21:00") },
      ...{ scheduledDepartureAt: kst("2026-10-20", "06:21:30"), basis: "provider", stopsAway: 2, runId: "4/2026-10-20/4517", vehicleId: null, headsign: "오이도" },
      ...{ isFirstRun: false, isLastRun: null, isExpress: false, providerText: null },
    };
    arrivals.callsByPlatform.set("S1-4-420", [live]);

    const board = await door.listDepartures(query("4", LINE4_DOWN, kst("2026-10-20", "06:20:00")));

    expect(board.departures[0]?.board).toEqual({ ...live, isFirstRun: expect.any(Boolean), isLastRun: false });
    expect(board.departures[0]?.alight).toMatchObject({ basis: "estimate", expectedArrivalAt: kst("2026-10-20", "07:15:00") });
    expect(arrivals.reads).toEqual(["S1-4-420"]);
  });

  it("Holiday table: boards a public holiday's first train after 10:00 from the holiday table, not the weekday one", async () => {
    const { holidays, door } = setup();
    holidays.names.set("2026-10-21", "a holiday");

    const board = await door.listDepartures(query("4", LINE4_DOWN, kst("2026-10-21", "10:00:00")));

    expect(board.departures[0]?.board).toMatchObject({ runId: "4/2026-10-21/4547", scheduledDepartureAt: kst("2026-10-21", "10:07:30") });
  });

  it("After midnight: boards the previous service day's last 1호선 train from 금정, past 24:00", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("1", LINE1_DOWN, kst("2026-10-21", "00:00:00")));

    expect(board.departures.map(({ board: call, alight }) => [call.runId, call.scheduledDepartureAt, alight?.scheduledArrivalAt, call.isLastRun])).toEqual([
      ["1/2026-10-20/0515", kst("2026-10-21", "00:02:00"), kst("2026-10-21", "00:13:00"), true],
    ]);
  });

  it("Day ended: names the next service day's first train as the next service, reading Saturday's table once for three polls", async () => {
    const { repository, door } = setup();
    const lateFriday = query("4", LINE4_DOWN, kst("2026-10-24", "01:30:00"));

    const boards = [await door.listDepartures(lateFriday), await door.listDepartures(lateFriday), await door.listDepartures(lateFriday)];

    expect(boards.map((board) => [board.departures.length, board.nextServiceAt])).toEqual([
      [0, kst("2026-10-24", "10:07:30")],
      [0, kst("2026-10-24", "10:07:30")],
      [0, kst("2026-10-24", "10:07:30")],
    ]);
    expect(partKeys(repository.tableReads)).toEqual(["S1-4-weekday", "S1-4-saturday", "S1-4-weekday"]);
  });

  it("Day ended, Saturday's table unreadable once: names the next service on a later poll the same night", async () => {
    let now = kst("2026-10-24", "01:30:00");
    const { repository, door } = setup(undefined, undefined, { now: () => now });
    const lateFriday = query("4", LINE4_DOWN, now);
    await door.listDepartures(query("4", LINE4_DOWN, kst("2026-10-23", "08:00:00")));
    repository.failWith = new Error("cluster unreachable");
    await expect(door.listDepartures(lateFriday)).rejects.toBeInstanceOf(DepartureUnavailableError);

    repository.failWith = null;
    now = new Date(now.getTime() + 60_000);
    const board = await door.listDepartures(lateFriday);

    expect(board.nextServiceAt).toEqual(kst("2026-10-24", "10:07:30"));
  });

  it.each([
    ["a platform of another line", "4", ["S1-4-420", "KR-1-P149"]],
    ["a platform the code does not serve", "4", ["S1-4-420", "KR-4-999"]],
    ["no alight platform", "4", ["S1-4-420", null]],
    ["a ride no train runs", "4", ["S1-4-433", "S1-4-433"]],
  ] as const)("throws DepartureUnavailableError for %s", async (_case, lineId, stops) => {
    const { door } = setup();

    const listed = door.listDepartures(query(lineId, [...stops], kst("2026-10-20", "08:00:00")));

    await expect(listed).rejects.toBeInstanceOf(DepartureUnavailableError);
  });

  it("throws DepartureUnavailableError naming the table when the day's table is not stored", async () => {
    const { door } = setup(subwayTimetablesFixture().filter((table) => !(table.operator === "S1" && table.line === "4" && table.dayType === "weekday")));

    const listed = door.listDepartures(query("4", LINE4_DOWN, kst("2026-10-20", "08:00:00")));

    await expect(listed).rejects.toThrow(new DepartureUnavailableError("The subway timetables are unavailable: S1-4-weekday"));
  });
});

describe("SubwayTimetableDeparturesService.listDepartures: the stops each train passes", () => {
  const TUESDAY_07_50 = kst("2026-10-20", "07:50:00");
  const TO_SADANG = ["동대문", "동대문역사문화공원", "충무로", "명동", "회현", "서울역", "숙대입구", "삼각지", "신용산", "이촌", "동작", "총신대입구(이수)"];
  const namesOf = (stops: readonly { name: string }[] | null | undefined) => stops?.map((place) => place.name);

  it("혜화 to 사당: lists the twelve stations between, in travel order, each placed by its station id and coords", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("4", ["S1-4-420", "S1-4-433"], TUESDAY_07_50));

    const [first] = board.departures;
    expect(namesOf(first?.stops)).toEqual(TO_SADANG);
    expect(first?.stops?.[0]).toEqual({ kind: "subway_station", id: "dongdaemun", name: "동대문", coords: { lat: 37.57093, lng: 127.009287 }, platformId: "S1-4-421", action: null });
    expect(board.departures.every((departure) => namesOf(departure.stops)?.join() === TO_SADANG.join())).toBe(true);
  });

  it("혜화 to 금정: passes 사당, served and tappable, then 남태령 and the 과천선 stations", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("4", ["S1-4-420", "KR-4-443"], TUESDAY_07_50));

    const stops = board.departures[0]?.stops ?? [];
    expect(namesOf(stops)).toEqual([...TO_SADANG, "사당", "남태령", "선바위", "경마공원", "대공원", "과천", "정부과천청사", "인덕원", "평촌", "범계"]);
    expect(stops[12]).toMatchObject({ id: "sadang", platformId: "S1-4-433", action: { actionType: "route", actionValue: "/map?place=subway_station:sadang" } });
  });

  it("Reverse: 사당 to 혜화 lists the same stations the other way", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("4", ["S1-4-433", "S1-4-420"], TUESDAY_07_50));

    expect(namesOf(board.departures[0]?.stops)).toEqual([...TO_SADANG].reverse());
  });

  it("금정 to 성균관대: a local lists 군포, 당정 and 의왕, an express only 의왕, where its own row stops", async () => {
    const { door } = setup();

    const board = await door.listDepartures(query("1", LINE1_DOWN, kst("2026-10-20", "07:30:00")));

    const stopsByRun = new Map(board.departures.map((departure) => [departure.board.runId, [departure.board.isExpress, namesOf(departure.stops)]]));
    expect(stopsByRun.get("1/2026-10-20/1903")).toEqual([true, ["의왕"]]);
    expect(stopsByRun.get("1/2026-10-20/0415")).toEqual([false, ["군포", "당정", "의왕"]]);
  });

  it("No topology: lists every train with no stops, the board still serving", async () => {
    const { door } = setup(subwayTimetablesFixture(), new FakeSubwayTopologyRepository());

    const board = await door.listDepartures(query("4", ["S1-4-420", "S1-4-433"], TUESDAY_07_50));

    expect(board.departures.length).toBeGreaterThan(0);
    expect(board.departures.every((departure) => departure.stops === undefined)).toBe(true);
  });
});
