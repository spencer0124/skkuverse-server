const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../../infra/logger", () => mockLogger);

import "moment/locale/ko";
import moment from "moment-timezone";
import { FakeBusCacheRepository } from "../../../../__tests__/helpers/fakes/bus/bus-cache.repository.fake";
import { FakeBusRealtimeHsscClient } from "../../../../__tests__/helpers/fakes/bus/bus-realtime-hssc.client.fake";
import { FakeBusRealtimeHsscRepository } from "../../../../__tests__/helpers/fakes/bus/bus-realtime-hssc.repository.fake";
import { asReal } from "../../../../__tests__/helpers/fakes/public-of";
import { hsscBusDoc } from "../../../../__tests__/helpers/bus/bus-cache-docs";
import { logText } from "../../../../__tests__/helpers/log-text";
import type { Clock } from "../../../infra/clock";
import type { BusCacheRepository } from "../../cache/bus-cache.repository";
import { BusCacheService } from "../../cache/bus-cache.service";
import type { BusRealtimeHsscClient } from "./bus-realtime-hssc.client";
import type { BusRealtimeHsscRepository } from "./bus-realtime-hssc.repository";
import { BusRealtimeHsscService } from "./bus-realtime-hssc.service";

const NOW = new Date("2026-10-20T01:00:00Z");
const clock: Clock = { now: () => NOW };

function koreanNow(offsetMinutes = 0): string {
  const t = moment(NOW).tz("Asia/Seoul");
  if (offsetMinutes) t.subtract(offsetMinutes, "minutes");
  return t.locale("ko").format("YYYY-MM-DD a h:mm:ss");
}

function createApiItem(
  stop_name: string,
  seq: string,
  get_date: string,
  line_no = "1",
  stop_no = "1",
) {
  return { stop_name, seq, get_date, line_no, stop_no, inout: "LEFT" };
}

let client: FakeBusRealtimeHsscClient;
let busCache: FakeBusCacheRepository;
let feedLog: FakeBusRealtimeHsscRepository;
let service: BusRealtimeHsscService;

beforeEach(() => {
  client = new FakeBusRealtimeHsscClient();
  busCache = new FakeBusCacheRepository(clock);
  feedLog = new FakeBusRealtimeHsscRepository();
  const cache = new BusCacheService(asReal<BusCacheRepository>(busCache));
  service = new BusRealtimeHsscService(asReal<BusRealtimeHsscClient>(client), cache, asReal<BusRealtimeHsscRepository>(feedLog), clock);
});

describe("BusRealtimeHsscService.listBuses", () => {
  it("initially returns empty array", async () => {
    expect(await service.listBuses()).toEqual([]);
  });

  it("serves bus_cache over the process's own memory", async () => {
    busCache.values.set("hssc", [hsscBusDoc({ sequence: "3" })]);

    expect(await service.listBuses()).toEqual([hsscBusDoc({ sequence: "3" })]);
  });
});

describe("BusRealtimeHsscService.findStopEvents", () => {
  it("answers each cached bus as its latest stop event, with the write instant", async () => {
    busCache.values.set("hssc", [hsscBusDoc({ line_no: "32150", seq: "0" }), hsscBusDoc({ seq: "x" })]);
    busCache.writtenAt = new Date("2026-10-20T00:59:55Z");

    const events = await service.findStopEvents();

    expect(events.checkedAt).toEqual(new Date("2026-10-20T00:59:55Z"));
    expect(events.events.map((event) => [event.vehicleId, event.seq])).toEqual([["32150", 0]]);
  });

  it("answers no event and no write instant before the poller wrote", async () => {
    expect(await service.findStopEvents()).toEqual({ events: [], checkedAt: null });
  });
});

describe("BusRealtimeHsscService.listBuses after its own tick, because every role reads bus_cache only", () => {
  it("serves no bus once the bus_cache entry is gone, though a tick filled the process's memory", async () => {
    client.buses = [createApiItem("혜화동로터리", "6", koreanNow())];
    await service.refresh();
    busCache.values.delete("hssc");

    const buses = await service.listBuses();

    expect(buses).toEqual([]);
  });

  it("keeps the first sighting across ticks while bus_cache serves", async () => {
    client.buses = [createApiItem("혜화동로터리", "6", koreanNow(2))];
    await service.refresh();
    busCache.values.delete("hssc");
    client.buses = [createApiItem("혜화동로터리", "6", koreanNow())];

    await service.refresh();

    expect((await service.listBuses())[0]!.estimatedTime).toBe(120);
  });
});

describe("BusRealtimeHsscService.refresh", () => {
  describe("stopNameMapping", () => {
    it("maps 농구장정류소 correctly", async () => {
      client.buses = [createApiItem("농구장정류소", "5", koreanNow())];

      await service.refresh();

      const result = await service.listBuses();
      expect(result.length).toBe(1);
      expect(result[0]!.stationName).toBe("농구장 (셔틀버스정류소)");
    });

    it("maps 혜화동로터리 correctly", async () => {
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow())];

      await service.refresh();

      const result = await service.listBuses();
      expect(result.length).toBe(1);
      expect(result[0]!.stationName).toBe("혜화동로터리 [미정차]");
    });

    it("passes unmapped names through", async () => {
      client.buses = [createApiItem("새로운정류장", "3", koreanNow())];

      await service.refresh();

      expect((await service.listBuses())[0]!.stationName).toBe("새로운정류장");
    });
  });

  describe("sequence calculation", () => {
    it.each([
      [5, "1"],
      [0, "7"],
      [8, "4"],
      [10, "6"],
    ])("seq=%i → realsequence=%s", async (seq, expected) => {
      client.buses = [createApiItem("성균관대입구사거리", String(seq), koreanNow())];

      await service.refresh();

      expect((await service.listBuses())[0]!.sequence).toBe(expected);
    });
  });

  describe("time filtering", () => {
    it("keeps items within 10min for non-농구장 stations", async () => {
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow(5))];

      await service.refresh();

      expect((await service.listBuses()).length).toBe(1);
    });

    it("filters out items older than 10min for non-농구장 stations", async () => {
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow(15))];

      await service.refresh();

      expect((await service.listBuses()).length).toBe(0);
    });

    it("filters out 농구장 items older than 3min", async () => {
      client.buses = [createApiItem("농구장정류소", "5", koreanNow(4))];

      await service.refresh();

      expect((await service.listBuses()).length).toBe(0);
    });

    it("keeps 농구장 items within 3min", async () => {
      client.buses = [createApiItem("농구장정류소", "5", koreanNow(2))];

      await service.refresh();

      expect((await service.listBuses()).length).toBe(1);
    });

    it("keeps a 농구장 bus laying over 4 minutes in bus_cache, which listBuses leaves out", async () => {
      client.buses = [createApiItem("농구장정류소", "5", koreanNow(4))];

      await service.refresh();

      expect(busCache.values.get("hssc")).toHaveLength(1);
      expect(await service.listBuses()).toEqual([]);
    });

    it("drops a 농구장 bus laying over 16 minutes from bus_cache", async () => {
      client.buses = [createApiItem("농구장정류소", "5", koreanNow(16))];

      await service.refresh();

      expect(busCache.values.get("hssc")).toEqual([]);
    });
  });

  describe("dwell timer", () => {
    it("keeps a bus's first sighting at the same stop, so its seconds there grow", async () => {
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow(2))];
      await service.refresh();
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow())];

      await service.refresh();

      expect((await service.listBuses())[0]!.estimatedTime).toBe(120);
    });
  });

  describe("empty/error responses", () => {
    it("handles empty API response", async () => {
      client.buses = [];

      await service.refresh();

      expect(await service.listBuses()).toEqual([]);
    });

    it("rejects on an API error and keeps the previous state", async () => {
      client.failWith = new Error("Network error");

      await expect(service.refresh()).rejects.toThrow("Network error");
      expect(await service.listBuses()).toEqual([]);
    });

    it("rejects when the bus_cache write fails — api replicas would serve stale data", async () => {
      client.buses = [];
      busCache.failWith = new Error("mongo down");

      await expect(service.refresh()).rejects.toThrow("mongo down");
    });

    it("stores an empty tick under `hssc`, so the key outlives a night with no bus", async () => {
      client.buses = [];

      await service.refresh();

      expect(busCache.values.get("hssc")).toEqual([]);
    });

    it("writes nothing on an API error", async () => {
      client.failWith = new Error("HSSC response is not an array (string)");

      await expect(service.refresh()).rejects.toThrow("not an array");
      expect(busCache.values.has("hssc")).toBe(false);
    });

    it("stores what it keeps under `hssc`", async () => {
      client.buses = [createApiItem("혜화동로터리", "6", koreanNow())];

      await service.refresh();

      expect(busCache.values.get("hssc")).toEqual([expect.objectContaining({ stationName: "혜화동로터리 [미정차]" })]);
    });
  });
});

describe("BusRealtimeHsscService.refresh with a row that goes back in the lap, which the deprecated route reads as the feed's row and the live route as the held one", () => {
  const atRotary = (seq: string, inout: string, get_date: string) => ({ line_no: "32149", inout, stop_no: `2842${seq}`, seq, stop_name: "혜화동로터리", get_date });

  it("stores the feed's row for the deprecated route and holds the previous anchor row for the live route", async () => {
    client.buses = [atRotary("1", "LEFT", koreanNow(1))];
    await service.refresh();
    client.buses = [atRotary("10", "LEFT_LAST", koreanNow())];

    await service.refresh();

    expect(busCache.values.get("hssc")).toEqual([
      expect.objectContaining({ seq: "10", inout: "LEFT_LAST", sequence: "6", anchorRow: { seq: "1", inout: "LEFT", get_date: koreanNow(1), stationName: "혜화동로터리 [미정차]", eventDate: moment(NOW).tz("Asia/Seoul").subtract(1, "minutes").format("YYYY-MM-DD HH:mm:ss") } }),
    ]);
    expect((await service.listBuses()).map(({ sequence, estimatedTime }) => [sequence, estimatedTime])).toEqual([["6", 0]]);
    expect((await service.findStopEvents()).events.map(({ seq, inout }) => [seq, inout])).toEqual([[1, "LEFT"]]);
  });

  it("anchors on the feed's row again once it moves forward, storing no anchor row", async () => {
    client.buses = [atRotary("1", "LEFT", koreanNow(2))];
    await service.refresh();
    client.buses = [atRotary("10", "LEFT_LAST", koreanNow(1))];
    await service.refresh();
    client.buses = [{ line_no: "32149", inout: "EMERGENCY", stop_no: "284002", seq: "2", stop_name: "성균관대입구사거리", get_date: koreanNow() }];

    await service.refresh();

    expect(busCache.values.get("hssc")![0]).not.toHaveProperty("anchorRow");
    expect((await service.findStopEvents()).events.map(({ seq, inout }) => [seq, inout])).toEqual([[2, "EMERGENCY"]]);
  });

  it("stores no anchor row key for a bus moving forward, so the cached document keeps its shape", async () => {
    client.buses = [atRotary("10", "LEFT_LAST", koreanNow(1))];
    await service.refresh();
    client.buses = [{ line_no: "32149", inout: "ENTERED", stop_no: "285693", seq: "0", stop_name: "혜화역 1번출구 셔틀버스 정류소", get_date: koreanNow() }];

    await service.refresh();

    expect(Object.keys(busCache.values.get("hssc")![0]!)).not.toContain("anchorRow");
  });
});

describe("BusRealtimeHsscService.refresh feed event log", () => {
  const LEFT_AT_ROTARY = { line_no: "32149", inout: "LEFT", stop_no: "284258", seq: "1", stop_name: "혜화동로터리", get_date: "2026-10-20 오전 9:59:30" };

  it("appends each row as an event with its parsed time and the tick's time", async () => {
    client.buses = [LEFT_AT_ROTARY];

    await service.refresh();

    expect(feedLog.feedEvents).toEqual([
      {
        lineNo: "32149",
        seq: 1,
        stopNo: "284258",
        stopName: "혜화동로터리",
        inout: "LEFT",
        getDate: new Date("2026-10-20T00:59:30.000Z"),
        rawGetDate: "2026-10-20 오전 9:59:30",
        polledAt: NOW,
      },
    ]);
  });

  it("hands a row the feed repeats on the next tick to no write", async () => {
    client.buses = [LEFT_AT_ROTARY];
    await service.refresh();

    await service.refresh();

    expect(feedLog.batches.map((batch) => batch.length)).toEqual([1, 0]);
  });

  it("appends the next event of a line, at the same stop or the next", async () => {
    client.buses = [{ ...LEFT_AT_ROTARY, inout: "ENTERED", get_date: "2026-10-20 오전 9:59:10" }];
    await service.refresh();
    client.buses = [LEFT_AT_ROTARY];
    await service.refresh();
    client.buses = [{ ...LEFT_AT_ROTARY, seq: "2", get_date: "2026-10-20 오전 10:01:02" }];

    await service.refresh();

    expect(feedLog.feedEvents.map((event) => [event.seq, event.inout])).toEqual([
      [1, "ENTERED"],
      [1, "LEFT"],
      [2, "LEFT"],
    ]);
  });

  it("appends a row too stale to serve, a frozen line included, once", async () => {
    const frozen = { ...LEFT_AT_ROTARY, line_no: "32153", get_date: "2025-02-14 오후 3:04:05" };
    client.buses = [frozen];
    await service.refresh();

    await service.refresh();

    expect(busCache.values.get("hssc")).toEqual([]);
    expect(feedLog.feedEvents).toEqual([expect.objectContaining({ lineNo: "32153", getDate: new Date("2025-02-14T06:04:05.000Z") })]);
  });

  it("keeps an EMERGENCY row as received", async () => {
    client.buses = [{ ...LEFT_AT_ROTARY, inout: "EMERGENCY" }];

    await service.refresh();

    expect(feedLog.feedEvents.map((event) => event.inout)).toEqual(["EMERGENCY"]);
  });

  it("leaves out a row whose time does not parse and logs the rest", async () => {
    client.buses = [{ ...LEFT_AT_ROTARY, line_no: "32150", get_date: "2026-10-20 9:59:30" }, LEFT_AT_ROTARY];

    await service.refresh();

    expect(feedLog.feedEvents.map((event) => event.lineNo)).toEqual(["32149"]);
  });

  it("stores an event a restarted poller sends again once", async () => {
    client.buses = [LEFT_AT_ROTARY];
    await service.refresh();
    const restarted = new BusRealtimeHsscService(
      asReal<BusRealtimeHsscClient>(client),
      new BusCacheService(asReal<BusCacheRepository>(busCache)),
      asReal<BusRealtimeHsscRepository>(feedLog),
      clock,
    );

    await restarted.refresh();

    expect(feedLog.feedEvents).toHaveLength(1);
  });

  it("rejects when the log write fails, after bus_cache is written, and retries the event on the next tick", async () => {
    client.buses = [LEFT_AT_ROTARY];
    feedLog.failWith = new Error("mongo down");

    await expect(service.refresh()).rejects.toThrow("mongo down");
    expect(busCache.values.has("hssc")).toBe(true);
    feedLog.failWith = null;
    await service.refresh();
    expect(feedLog.feedEvents).toEqual([expect.objectContaining({ lineNo: "32149", inout: "LEFT" })]);
  });

  it("writes no event on an API error", async () => {
    client.failWith = new Error("Network error");

    await expect(service.refresh()).rejects.toThrow("Network error");
    expect(feedLog.batches).toEqual([]);
  });
});

describe("BusRealtimeHsscService.refresh feed format change", () => {
  const PARSED = { line_no: "32149", inout: "LEFT", stop_no: "284258", seq: "1", stop_name: "혜화동로터리", get_date: "2026-10-20 오전 9:59:30" };
  const UNPARSED = { ...PARSED, get_date: "2026-10-20 09:59:30" };
  const warnings = () => mockLogger.warn.mock.calls.filter(([fields]) => fields.event === "bus.hssc.feed_events_unparsed");
  const recoveries = () => mockLogger.info.mock.calls.filter(([fields]) => fields.event === "bus.hssc.feed_events_parsed");

  beforeEach(() => {
    mockLogger.warn.mockClear();
    mockLogger.info.mockClear();
  });

  it("warns once, with a raw get_date, while every row of every tick fails to parse", async () => {
    client.buses = [UNPARSED, { ...UNPARSED, line_no: "32150" }];

    await service.refresh();
    await service.refresh();
    await service.refresh();

    expect(warnings()).toHaveLength(1);
    expect(logText(warnings()[0])).toContain("2026-10-20 09:59:30");
  });

  it("does not warn while one row of the tick parses", async () => {
    client.buses = [UNPARSED, PARSED];

    await service.refresh();

    expect(warnings()).toEqual([]);
  });

  it("does not warn for a tick with no row", async () => {
    client.buses = [];

    await service.refresh();

    expect(warnings()).toEqual([]);
    expect(recoveries()).toEqual([]);
  });

  it("keeps the warning through a night with no row, so the format change is not reported twice", async () => {
    client.buses = [UNPARSED];
    await service.refresh();
    client.buses = [];
    await service.refresh();
    client.buses = [UNPARSED];

    await service.refresh();

    expect(warnings()).toHaveLength(1);
    expect(recoveries()).toEqual([]);
  });

  it("logs the recovery once rows parse again, and warns again on the next change", async () => {
    client.buses = [UNPARSED];
    await service.refresh();
    client.buses = [];
    await service.refresh();
    client.buses = [PARSED];
    await service.refresh();
    await service.refresh();
    client.buses = [UNPARSED];

    await service.refresh();

    expect(recoveries()).toHaveLength(1);
    expect(warnings()).toHaveLength(2);
  });
});

describe("BusRealtimeHsscService.refresh on a get_date the feed writes another way, which is read as far as it can be", () => {
  const written = () => busCache.values.get("hssc");
  const stampedAs = (get_date: unknown) => createApiItem("혜화동로터리", "6", get_date as string);

  it.each([
    ["no 오전 or 오후", "2026-10-20 9:59:30"],
    ["a T between the date and the time", "2026-10-20T09:59:30"],
    ["text after the seconds", "2026-10-20 오전 9:59:30 extra"],
    ["no separator at all", "20261020095930"],
  ])("stores the KST time of a get_date with %s", async (_shape, get_date) => {
    client.buses = [stampedAs(get_date)];

    await service.refresh();

    expect(written()).toMatchObject([{ eventDate: "2026-10-20 09:59:30", estimatedTime: 30 }]);
  });

  it.each([
    ["is empty", ""],
    ["names no date", "09:59:30"],
    ["is a word", "soon"],
    ["is missing", undefined],
    ["is null", null],
  ])("keeps the bus with no time of its own when get_date %s", async (_shape, get_date) => {
    client.buses = [stampedAs(get_date)];

    await service.refresh();

    expect(written()).toMatchObject([{ eventDate: "Invalid date", estimatedTime: Number.NaN }]);
  });

  it("drops a get_date with a date and no time, read as that day's 00:00", async () => {
    client.buses = [stampedAs("2026-10-20")];

    await service.refresh();

    expect(written()).toEqual([]);
  });

  it("keeps the unreadable first sighting while the bus stays at the stop", async () => {
    client.buses = [stampedAs("soon")];
    await service.refresh();
    client.buses = [stampedAs(koreanNow())];

    await service.refresh();

    expect(written()).toMatchObject([{ eventDate: "Invalid date", estimatedTime: Number.NaN }]);
  });
});
