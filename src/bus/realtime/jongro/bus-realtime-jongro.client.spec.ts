/**
 * BusRealtimeJongroClient over a mocked axios: TOPIS's arrival and position
 * envelopes translated to the cached shapes (an arrival row's two buses with
 * their numbers parsed, a row without them rejected), "0" and "4" accepted, any other
 * header code rejected with the code attached, "4" (no result, TOPIS's
 * overnight answer) read as an empty list, and any other answer without a
 * list rejected; a position row's vehicle, section, stop flag and KST
 * observation time kept, a row with one of them malformed rejected, and its
 * lastStTm kept as a number when it is one, and both endpoints' busType kept
 * as the vehicle's type, left out when TOPIS sends none or a code it does not
 * document. Each URL is built from the route's
 * TOPIS id and SEOUL_BUS_SERVICE_KEY at the call, so importing the route config
 * needs no key, and a role that does not poll refuses to build one (ADR 0012, D4).
 * 7800, which TOPIS answers by its GBIS route id, reads the same way.
 * Each arrival row keeps the route's headway (`term`, minutes) and the station's
 * first and last run (`firstTm`, `lastTm`) as instants at +09:00, a last run after
 * midnight on the next day as TOPIS dates it; a value that is no number or no
 * 14-digit time is left out rather than guessed (ADR 0022, D7).
 * An answer saying the key's daily quota is spent, in TOPIS's envelope or the
 * data.go.kr gateway's (code 22), rejects as a spent quota and also logs
 * `bus.topis.quota_exceeded` with the data.go.kr operation, at most once a
 * minute per operation, which an alert reads: every TOPIS route of that
 * operation stops until the quota resets. A failed call rejects with what
 * failed, from what TOPIS answered on 2026-11-03: the gateway's 401 for no or
 * an unregistered key as a refused key, which also logs `bus.topis.key_refused`
 * the same way, Apache's 503 page as an outage, a timeout as one; the logged
 * rejection carries neither the key nor the request.
 * A bus's arrival text (and the station's eta, the first bus's text) is cut
 * to 64 characters: every captured text is 15 or fewer, and the arrival rules
 * match patterns on it per request (security scan F8).
 */
jest.mock("axios", () => ({ get: jest.fn() }));
jest.mock("../../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));

import arrivalsFixture from "../../../../__tests__/nest/bus/fixtures/topis-jongro-arrivals.json";
import positionsFixture from "../../../../__tests__/nest/bus/fixtures/topis-jongro-positions.json";
import arrivals7800 from "../../../../__tests__/nest/bus/fixtures/topis-7800-arrivals.json";
import positions7800 from "../../../../__tests__/nest/bus/fixtures/topis-7800-positions.json";
import busTypesFixture from "../../../../__tests__/nest/bus/fixtures/topis-jongro-bus-types.json";
import gateway from "../../../../__tests__/nest/bus/fixtures/topis-gateway-answers.json";
import serviceHoursFixture from "../../../../__tests__/nest/bus/fixtures/topis-arrivals-service-hours.json";
import { ROUTE_7800, arrivalDocs7800, sightings7800 } from "../../../../__tests__/helpers/bus/topis-7800";
import { serviceHoursDocs } from "../../../../__tests__/helpers/bus/topis-service-hours";
import logger from "../../../infra/logger";
import { serializeError } from "../../../infra/log-redact";
import { JONGRO_ROUTES } from "../../bus.constants";
import { BusRealtimeJongroClient } from "./bus-realtime-jongro.client";

const jongroRoutes = JONGRO_ROUTES;

const axios = require("axios") as { get: jest.Mock };
const route07 = jongroRoutes.find((r) => r.code === "07")!;
const KEY = process.env.SEOUL_BUS_SERVICE_KEY;
const respond = (data: unknown) => axios.get.mockResolvedValue({ data });
// What TOPIS sends in a row's bus fields when it names no bus (topis-jongro-arrivals.json, the second bus of jongro07Waiting ord 2).
const NO_BUS_FIELDS = Object.fromEntries(
  ["1", "2"].flatMap((slot) => [
    [`vehId${slot}`, "0"],
    [`plainNo${slot}`, " "],
    [`sectOrd${slot}`, "0"],
    [`traTime${slot}`, "0"],
    [`isLast${slot}`, "0"],
    [`rerdie_Div${slot}`, "0"],
    [`reride_Num${slot}`, "0"],
    [`arrmsg${slot}`, "출발대기"],
  ]),
);

beforeEach(() => {
  jest.clearAllMocks();
});

describe("BusRealtimeJongroClient.fetchArrivals", () => {
  it("maps bus list data correctly", async () => {
    // Arrange
    respond({
      msgHeader: { headerCd: "0" },
      msgBody: {
        itemList: [
          {
            ...NO_BUS_FIELDS,
            stId: "100900197",
            staOrd: "1",
            stNm: "명륜새마을금고",
            plainNo1: "서울74사5537",
            mkTm: "2024-01-01 12:00:00",
            arsId: "01504",
            arrmsg1: "3분후[1번째 전]",
          },
        ],
      },
    });

    // Act
    const result = await new BusRealtimeJongroClient().fetchArrivals(route07);

    // Assert
    expect(result).toHaveLength(1);
    expect(result![0]).toMatchObject({
      stationId: "100900197",
      sequence: "1",
      stationName: "명륜새마을금고",
      carNumber: "5537",
      stationNumber: "01504",
      eta: "3분후[1번째 전]",
    });
    expect(axios.get).toHaveBeenCalledWith(
      `http://ws.bus.go.kr/api/rest/arrive/getArrInfoByRouteAll?serviceKey=${KEY}&busRouteId=100900004&resultType=json`,
      { timeout: 10000 },
    );
  });

  it("extracts last 4 chars of plainNo1 as carNumber", async () => {
    // Arrange
    respond({
      msgHeader: { headerCd: "0" },
      msgBody: {
        itemList: [
          { ...NO_BUS_FIELDS, stId: "100900204", staOrd: "1", stNm: "성균관대학교", plainNo1: "서울74사1234", mkTm: "", arsId: "01881", arrmsg1: "곧 도착" },
        ],
      },
    });

    // Act
    const result = await new BusRealtimeJongroClient().fetchArrivals(route07);

    // Assert
    expect(result![0]!.carNumber).toBe("1234");
  });

  it("handles empty itemList → empty list array", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [] } });

    // Act & Assert
    expect(await new BusRealtimeJongroClient().fetchArrivals(route07)).toHaveLength(0);
  });

  it("reads no result (4) as an empty list, so the tick still writes", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "4", headerMsg: "결과가 없습니다." }, msgBody: { itemList: null } });

    // Act & Assert
    expect(await new BusRealtimeJongroClient().fetchArrivals(route07)).toEqual([]);
  });

  it("rejects a body with no envelope, naming the list", async () => {
    // Arrange
    respond(null);

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      upstream: "topis",
      message: "TOPIS response has no itemList (jongro 07 list)",
    });
  });

  it("rejects a 0 answer whose itemList is null", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: null } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      headerCd: "0",
    });
  });

  it("rejects on a TOPIS error code, carrying the code", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "7", headerMsg: "인증 실패" }, msgBody: { itemList: null } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      headerCd: "7",
      message: "TOPIS error code (jongro 07 list)",
    });
  });
});

// WHY: the realtime route derives each station's arrivals from the two buses a row names, so the client keeps
// both as TOPIS sent them, numbers parsed, next to the fields served before arrivals.
describe("BusRealtimeJongroClient.fetchArrivals buses", () => {
  const stationAt = async (response: unknown, staOrd: string) => {
    respond(response);
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals(route07);
    return arrivals.find((arrival) => arrival.sequence === staOrd)!;
  };

  it("keeps the first and the second bus of a captured row", async () => {
    // Act
    const station = await stationAt(arrivalsFixture.jongro07Running, "16");

    // Assert
    expect(station.buses).toEqual([
      {
        traTime: 128,
        sectOrd: 15,
        staOrd: 16,
        arrmsg: "2분8초후[1번째 전]",
        isLast: false,
        plainNo: "서울70사5537",
        vehId: "100000103",
        rerideDiv: 2,
        rerideNum: 0,
      },
      {
        traTime: 761,
        sectOrd: 3,
        staOrd: 16,
        arrmsg: "12분41초후[13번째 전]",
        isLast: false,
        plainNo: "서울70사5538",
        vehId: "100000114",
        rerideDiv: 2,
        rerideNum: 7,
      },
    ]);
  });

  it("keeps a second bus with no vehicle as TOPIS sent it", async () => {
    // Act
    const station = await stationAt(arrivalsFixture.jongro07Waiting, "2");

    // Assert
    expect(station.buses[1]).toEqual({
      traTime: 0,
      sectOrd: 0,
      staOrd: 2,
      arrmsg: "출발대기",
      isLast: false,
      plainNo: " ",
      vehId: "0",
      rerideDiv: 0,
      rerideNum: 0,
    });
  });

  it("keeps eta as the first bus's text and every field served before arrivals", async () => {
    // Act
    const station = await stationAt(arrivalsFixture.jongro07Waiting, "2");

    // Assert
    expect(station).toMatchObject({
      stationId: "100900221",
      sequence: "2",
      stationName: "학생회관",
      carNumber: "5536",
      eventDate: "2026-10-17 19:16:06.0",
      stationNumber: "01618",
      eta: "출발대기",
    });
  });

  it("reads the last-bus flag 1 as true", async () => {
    // Arrange
    const [row] = arrivalsFixture.jongro07Running.msgBody.itemList;
    const lastBus = { ...arrivalsFixture.jongro07Running, msgBody: { itemList: [{ ...row, isLast1: "1" }] } };

    // Act
    const station = await stationAt(lastBus, row!.staOrd);

    // Assert
    expect(station.buses.map((bus) => bus.isLast)).toEqual([true, false]);
  });

  it("reads a passenger count or congestion type that is not a number as null", async () => {
    // Arrange
    const [row] = arrivalsFixture.jongro07Running.msgBody.itemList;
    const blank = { ...arrivalsFixture.jongro07Running, msgBody: { itemList: [{ ...row, rerdie_Div1: "", reride_Num1: "" }] } };

    // Act
    const station = await stationAt(blank, row!.staOrd);

    // Assert
    expect(station.buses[0]).toMatchObject({ rerideDiv: null, rerideNum: null });
  });

  it("cuts an arrival text over 64 characters to 64, in the bus and in the eta", async () => {
    // Arrange
    const [row] = arrivalsFixture.jongro07Running.msgBody.itemList;
    const longText = `1분${" ".repeat(100_000)}`;
    const atCap = "[막차]".padEnd(64, "가");
    const longRow = { ...arrivalsFixture.jongro07Running, msgBody: { itemList: [{ ...row, arrmsg1: longText, arrmsg2: atCap }] } };

    // Act
    const station = await stationAt(longRow, row!.staOrd);

    // Assert
    expect(station.buses.map((bus) => bus.arrmsg)).toEqual([longText.slice(0, 64), atCap]);
    expect(station.eta).toBe(longText.slice(0, 64));
  });

  it("rejects a row whose travel time is not a number, naming the field", async () => {
    // Arrange
    const [row] = arrivalsFixture.jongro07Running.msgBody.itemList;
    respond({ ...arrivalsFixture.jongro07Running, msgBody: { itemList: [{ ...row, traTime2: null }] } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      upstream: "topis",
      message: "TOPIS row has a non-numeric traTime2 (jongro 07 list)",
    });
  });
});

describe("BusRealtimeJongroClient.fetchSightings", () => {
  it("maps location data", async () => {
    // Arrange
    respond({
      msgHeader: { headerCd: "0" },
      msgBody: {
        itemList: [
          {
            lastStnId: "100900197",
            gpsX: "126.998",
            gpsY: "37.587",
            plainNo: "서울74사5537",
            trnstnid: "100900028",
            vehId: "100000103",
            sectOrd: "6",
            sectDist: "0.1",
            fullSectDist: "0.3",
            stopFlag: "0",
            dataTm: "20261020100000",
          },
        ],
      },
    });

    // Act
    const result = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    // WHY: the row carries the vehicle fields as TOPIS does, plainNo the full plate as TOPIS sent it (ADR 0019, D6).
    expect(result).toEqual([
      {
        stationId: "100900197",
        latitude: "37.587",
        longitude: "126.998",
        carNumber: "5537",
        plainNo: "서울74사5537",
        turnaroundStationId: "100900028",
        vehicleId: "100000103",
        sectOrd: 6,
        sectDist: 0.1,
        fullSectDist: 0.3,
        isAtStop: false,
        observedAt: "2026-10-20T10:00:00+09:00",
      },
    ]);
    expect(axios.get).toHaveBeenCalledWith(
      `http://ws.bus.go.kr/api/rest/buspos/getBusPosByRtid?serviceKey=${KEY}&busRouteId=100900004&resultType=json`,
      { timeout: 10000 },
    );
  });

  it("reads no result (4), TOPIS's overnight answer, as no bus", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "4", headerMsg: "결과가 없습니다." }, msgBody: { itemList: null } });

    // Act & Assert
    expect(await new BusRealtimeJongroClient().fetchSightings(route07)).toEqual([]);
  });

  it("rejects a body with no envelope, naming the location list", async () => {
    // Arrange
    respond("<OpenAPI_ServiceResponse></OpenAPI_ServiceResponse>");

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      message: "TOPIS response has no itemList (jongro 07 location)",
    });
  });

  it("rejects each route's tick on an API error", async () => {
    // Arrange
    axios.get.mockRejectedValue(new Error("Network error"));

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toThrow("Network error");
  });

  it("rejects on a TOPIS error code, naming the location list", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "8", headerMsg: "한도 초과" } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      upstream: "topis",
      headerCd: "8",
      headerMsg: "한도 초과",
      message: "TOPIS error code (jongro 07 location)",
    });
  });
});

// WHY: the registry sync follows the turnaround stop TOPIS names on every position row (ADR 0014, D4).
describe("BusRealtimeJongroClient.fetchSightings turnaround stop", () => {
  it("keeps each row's turnaround stop id (trnstnid)", async () => {
    // Arrange
    respond(positionsFixture.jongro07);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sightings.map((s) => [s.stationId, s.turnaroundStationId])).toEqual([
      ["100900221", "100900028"],
      ["100900043", "100900028"],
    ]);
  });
});

// WHY: getBusPosByRtid is the position endpoint that names the turnaround stop; it puts the coordinates in gpsY/gpsX
// and leaves tmX/tmY null (the 2026-10-17 capture), so a row without a stop or a coordinate is not its shape.
describe("BusRealtimeJongroClient.fetchSightings over getBusPosByRtid", () => {
  it("reads the coordinates from gpsY and gpsX, as strings", async () => {
    // Arrange
    respond(positionsFixture.jongro07);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    // WHY: each sighting also carries its vehicle fields, pinned below.
    expect(sightings.map(({ stationId, latitude, longitude, carNumber, turnaroundStationId }) => ({ stationId, latitude, longitude, carNumber, turnaroundStationId }))).toEqual([
      { stationId: "100900221", latitude: "37.586893", longitude: "126.994075", carNumber: "5538", turnaroundStationId: "100900028" },
      { stationId: "100900043", latitude: "37.576948", longitude: "127.002008", carNumber: "5537", turnaroundStationId: "100900028" },
    ]);
  });

  it("reads a row without trnstnid as naming no turnaround stop", async () => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, trnstnid: undefined }] } });

    // Act
    const [sighting] = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sighting).toHaveProperty("turnaroundStationId", undefined);
    expect(sighting!.stationId).toBe("100900221");
  });

  it.each(["lastStnId", "gpsX", "gpsY"])("rejects a row without %s, naming the field", async (field) => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, [field]: null }] } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      upstream: "topis",
      message: `TOPIS row has no ${field} (jongro 07 location)`,
    });
  });
});

// WHY: the vehicle, its place in the section, the stop flag and TOPIS's observation time are what the realtime
// response tracks a bus by; none was malformed in the 1,117 captured rows.
describe("BusRealtimeJongroClient.fetchSightings vehicle fields", () => {
  it("keeps each captured row's vehicle, section, stop flag and observation time", async () => {
    // Arrange
    respond(positionsFixture.jongro07);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sightings.map(({ vehicleId, sectOrd, sectDist, fullSectDist, isAtStop, observedAt }) => ({ vehicleId, sectOrd, sectDist, fullSectDist, isAtStop, observedAt }))).toEqual([
      { vehicleId: "100000114", sectOrd: 2, sectDist: 0.06, fullSectDist: 0.289, isAtStop: false, observedAt: "2026-10-17T19:11:45+09:00" },
      { vehicleId: "100000103", sectOrd: 14, sectDist: 0, fullSectDist: 0.295, isAtStop: true, observedAt: "2026-10-17T19:11:44+09:00" },
    ]);
  });

  it.each([
    ["vehId", "", "vehId"],
    ["vehId", null, "vehId"],
    ["sectOrd", "x", "sectOrd"],
    ["sectDist", null, "sectDist"],
    ["fullSectDist", "", "fullSectDist"],
    ["dataTm", "2026-10-17 19:11:45", "dataTm"],
  ])("rejects a row whose %s is %j, naming the field", async (field, value, named) => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, [field]: value }] } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toMatchObject({
      name: "UpstreamError",
      upstream: "topis",
      message: `TOPIS row has a malformed ${named} (jongro 07 location)`,
    });
  });

  it.each([
    ["1", true],
    ["0", false],
    [null, false],
  ])("reads stopFlag %j as at a stop: %s", async (stopFlag, expected) => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, stopFlag }] } });

    // Act
    const [sighting] = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sighting!.isAtStop).toBe(expected);
  });
});

// WHY: lastStTm, the seconds to the terminal, is 0 only at the origin, which tells an idling bus there
// apart from one creeping out; every one of the 1,117 captured rows carried it.
describe("BusRealtimeJongroClient.fetchSightings seconds to the terminal", () => {
  it("keeps each captured row's lastStTm as a number", async () => {
    // Arrange
    respond(positionsFixture.jongro07);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sightings.map((sighting) => sighting.lastStTm)).toEqual([1387, 711]);
  });

  it("reads lastStTm \"0\" as 0", async () => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, lastStTm: "0" }] } });

    // Act
    const [sighting] = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sighting!.lastStTm).toBe(0);
  });

  it.each([null, "", "x"])("reads lastStTm %j as unknown", async (lastStTm) => {
    // Arrange
    const [row] = positionsFixture.jongro07.msgBody.itemList;
    respond({ msgHeader: { headerCd: "0" }, msgBody: { itemList: [{ ...row, lastStTm }] } });

    // Act
    const [sighting] = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sighting!.lastStTm).toBeUndefined();
  });
});

describe("BusRealtimeJongroClient outside a polling role", () => {
  it("refuses to build a TOPIS URL under ROLE=api, naming the key, and sends nothing", async () => {
    // Arrange
    const previous = process.env.ROLE;
    process.env.ROLE = "api";
    axios.get.mockClear();

    try {
      // Act & Assert
      await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toThrow(/SEOUL_BUS_SERVICE_KEY/);
      await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toThrow(/SEOUL_BUS_SERVICE_KEY/);
      expect(axios.get).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.ROLE;
      else process.env.ROLE = previous;
    }
  });
});

// WHY: TOPIS answers 7800 (GBIS route 200000150) exactly as a Jongro route (2026-10-24 capture), so the client reads it
// unchanged: GPS on every bus, Gyeonggi plates, Sadang as the turnaround and busType 2, which the live route serves as no
// low-floor answer (ADR 0019, D13).
describe("BusRealtimeJongroClient over 7800's capture", () => {
  const route7800 = { code: "7800", busRouteId: "200000150" };

  it("reads all 15 position rows, busType 0 as general and 2 as articulated", async () => {
    // Arrange
    respond(positions7800);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route7800);

    // Assert
    expect(sightings).toHaveLength(15);
    expect(new Set(sightings.map(({ turnaroundStationId }) => turnaroundStationId))).toEqual(new Set(["121001315"]));
    expect(sightings.slice(0, 2).map(({ plainNo, busType }) => [plainNo, busType])).toEqual([
      ["경기70사1145", "articulated"],
      ["경기70사1132", "general"],
    ]);
  });

  it("reads the capture as the docs the 7800 route tests seed bus_cache with", async () => {
    // Arrange
    respond(arrivals7800);
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals(ROUTE_7800);
    respond(positions7800);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(ROUTE_7800);

    // Assert
    expect(arrivals).toEqual(arrivalDocs7800());
    expect(sightings).toEqual(sightings7800());
  });

  it("reads all 80 arrival rows, both directions, the virtual stations included", async () => {
    // Arrange
    respond(arrivals7800);

    // Act
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals(route7800);

    // Assert
    expect(arrivals).toHaveLength(80);
    expect(arrivals.find(({ sequence }) => sequence === "28")).toMatchObject({ stationName: "효행공원(미정차)", stationNumber: "0" });
  });
});

// WHY: the low-floor flag is the vehicle's, which both endpoints name per bus (2026-10-23 capture: route 07's bus 5538 is
// busType 1 on its position row and on every arrival slot naming it); a value TOPIS does not document is no information.
describe("BusRealtimeJongroClient bus type", () => {
  it("keeps each position row's busType as the sighting's bus type", async () => {
    // Arrange
    respond(busTypesFixture.positions);

    // Act
    const sightings = await new BusRealtimeJongroClient().fetchSightings(route07);

    // Assert
    expect(sightings.map(({ plainNo, busType }) => [plainNo, busType])).toEqual([
      ["서울70사5537", "general"],
      ["서울70사5538", "lowFloor"],
    ]);
  });

  it("keeps each arrival slot's busType as its bus's type", async () => {
    // Arrange
    respond(busTypesFixture.arrivals);

    // Act
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals(route07);

    // Assert
    const station = arrivals.find(({ sequence }) => sequence === "12")!;
    expect(station.buses.map(({ plainNo, busType }) => [plainNo, busType])).toEqual([
      ["서울70사5538", "lowFloor"],
      ["서울70사5536", "general"],
    ]);
  });

  it.each([["missing", undefined], ["undocumented", "9"], ["blank", ""]])("leaves a %s busType out of the sighting and the arrival bus", async (_case, code) => {
    // Arrange
    const [position] = busTypesFixture.positions.msgBody.itemList;
    const [, row] = busTypesFixture.arrivals.msgBody.itemList;
    axios.get
      .mockResolvedValueOnce({ data: { ...busTypesFixture.positions, msgBody: { itemList: [{ ...position, busType: code }] } } })
      .mockResolvedValueOnce({ data: { ...busTypesFixture.arrivals, msgBody: { itemList: [{ ...row, busType1: code, busType2: code }] } } });

    // Act
    const [sighting] = await new BusRealtimeJongroClient().fetchSightings(route07);
    const [arrival] = await new BusRealtimeJongroClient().fetchArrivals(route07);

    // Assert
    expect(sighting).not.toHaveProperty("busType");
    expect(arrival!.buses[0]).not.toHaveProperty("busType");
    expect(arrival!.buses[1]).not.toHaveProperty("busType");
  });
});

// WHY: every caller of production's key, a laptop's included, spends the same daily quota (docs/explanation/bus-architecture.md,
// "Invariants"), so a spent quota is told apart from any other refusal for its alert.
describe("BusRealtimeJongroClient over a spent daily quota", () => {
  const GATEWAY_REFUSAL =
    "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR</returnAuthMsg><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>";
  const quotaLines = () => jest.mocked(logger.error).mock.calls.filter(([fields]) => (fields as { event?: string }).event === "bus.topis.quota_exceeded").map(([fields]) => fields);

  it("Envelope says the limit is exceeded: rejects as a spent quota and logs the arrivals operation", async () => {
    // Arrange
    respond({ msgHeader: { headerCd: "22", headerMsg: "LIMITED NUMBER OF SERVICE REQUESTS EXCEEDS ERROR." }, msgBody: { itemList: null } });

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({ name: "UpstreamError", upstream: "topis", failure: { kind: "quota" } });
    expect(quotaLines()).toEqual([{ event: "bus.topis.quota_exceeded", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 }]);
  });

  it("Gateway answers its XML refusal in a 200: rejects and logs the positions operation", async () => {
    // Arrange
    respond(GATEWAY_REFUSAL);

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(ROUTE_7800)).rejects.toMatchObject({ name: "UpstreamError", failure: { kind: "quota" } });
    expect(quotaLines()).toEqual([{ event: "bus.topis.quota_exceeded", operation: "getBusPosByRtidList", code: "7800", suppressed: 0 }]);
  });

  it("Gateway refuses with an HTTP error: rejects as a spent quota and logs the operation", async () => {
    // Arrange
    const refused = Object.assign(new Error("Request failed with status code 429"), { response: { status: 429, data: GATEWAY_REFUSAL } });
    axios.get.mockRejectedValue(refused);

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({ name: "UpstreamError", upstream: "topis", failure: { kind: "quota" } });
    expect(quotaLines()).toEqual([{ event: "bus.topis.quota_exceeded", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 }]);
  });

  it("logs a spent quota once a minute per operation, counting the lines it left out", async () => {
    // Arrange
    jest.useFakeTimers({ now: new Date("2026-10-24T14:00:00Z") });
    const client = new BusRealtimeJongroClient();
    respond(GATEWAY_REFUSAL);

    // Act
    try {
      for (const route of [route07, ROUTE_7800, route07]) await client.fetchArrivals(route).catch(() => undefined);
      await client.fetchSightings(route07).catch(() => undefined);
      jest.setSystemTime(new Date("2026-10-24T14:01:00Z"));
      await client.fetchArrivals(ROUTE_7800).catch(() => undefined);
    } finally {
      jest.useRealTimers();
    }

    // Assert
    expect(quotaLines()).toEqual([
      { event: "bus.topis.quota_exceeded", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 },
      { event: "bus.topis.quota_exceeded", operation: "getBusPosByRtidList", code: "07", suppressed: 0 },
      { event: "bus.topis.quota_exceeded", operation: "getArrInfoByRouteAllList", code: "7800", suppressed: 2 },
    ]);
  });

  it("logs nothing for another refusal, a per-second limit or a failed request", async () => {
    // Arrange
    const perSecond = "<returnAuthMsg>LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND_EXCEEDS_ERROR</returnAuthMsg><returnReasonCode>23</returnReasonCode>";

    // Act
    respond({ msgHeader: { headerCd: "7", headerMsg: "인증 실패" }, msgBody: { itemList: null } });
    await new BusRealtimeJongroClient().fetchArrivals(route07).catch(() => undefined);
    respond(perSecond);
    await new BusRealtimeJongroClient().fetchArrivals(route07).catch(() => undefined);
    axios.get.mockRejectedValue(new Error("timeout of 10000ms exceeded"));
    await new BusRealtimeJongroClient().fetchSightings(route07).catch(() => undefined);

    // Assert
    expect(quotaLines()).toEqual([]);
  });
});


// WHY: the log line alone tells an outage from a refused key or a spent quota, so a refused key, the one a person
// must act on, is told apart without probing TOPIS by hand.
describe("BusRealtimeJongroClient over a failed call", () => {
  const URL_WITH_KEY = `http://ws.bus.go.kr/api/rest/arrive/getArrInfoByRouteAll?serviceKey=${KEY}&busRouteId=100900004&resultType=json`;
  const failWith = (fields: { response?: { status: number; data: unknown }; code?: string }) =>
    axios.get.mockRejectedValue(Object.assign(new Error("Request failed"), { config: { url: URL_WITH_KEY } }, fields));
  const refuseWith = ({ status, body }: { status: number; body: unknown }) => failWith({ response: { status, data: body } });
  const linesOf = (event: string) => jest.mocked(logger.error).mock.calls.filter(([fields]) => (fields as { event?: string }).event === event).map(([fields]) => fields);

  it.each([
    ["no key", gateway.noKey, "serviceKey 파라미터가 필요합니다."],
    ["an unregistered key", gateway.wrongKey, "유효하지 않은 서비스키입니다: 등록되지 않은 서비스키"],
  ])("rejects the gateway's 401 for %s as a refused key and logs bus.topis.key_refused", async (_case, answer, message) => {
    // Arrange
    refuseWith(answer);

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchArrivals(route07)).rejects.toMatchObject({ name: "UpstreamError", upstream: "topis", failure: { kind: "auth", status: 401, message } });
    expect(linesOf("bus.topis.key_refused")).toEqual([{ event: "bus.topis.key_refused", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 }]);
  });

  it.each([
    ["Apache's 503 page as an outage", () => refuseWith(gateway.outage), { kind: "outage", status: 503 }],
    ["a timeout as one", () => failWith({ code: "ECONNABORTED" }), { kind: "timeout" }],
    ["a refused connection as an outage", () => failWith({ code: "ECONNREFUSED" }), { kind: "outage", reason: "ECONNREFUSED" }],
  ])("rejects %s and logs no line of its own", async (_case, arrange, failure) => {
    // Arrange
    arrange();

    // Act & Assert
    await expect(new BusRealtimeJongroClient().fetchSightings(route07)).rejects.toMatchObject({ name: "UpstreamError", upstream: "topis", failure });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("logs the rejection with its kind, and neither the key nor the request", async () => {
    // Arrange
    refuseWith(gateway.wrongKey);

    // Act
    const logged = serializeError(await new BusRealtimeJongroClient().fetchArrivals(route07).catch((err: unknown) => err));

    // Assert
    expect(logged).toMatchObject({ type: "UpstreamError", message: expect.stringContaining("auth"), upstream: "topis", failure: { kind: "auth", status: 401 } });
    expect(JSON.stringify(logged)).not.toContain(KEY);
    expect(logged).not.toHaveProperty("config");
  });

  it("logs a refused key once a minute per operation, apart from a spent quota's line", async () => {
    // Arrange
    jest.useFakeTimers({ now: new Date("2026-11-03T04:00:00Z") });
    const client = new BusRealtimeJongroClient();

    // Act
    try {
      refuseWith(gateway.wrongKey);
      for (const route of [route07, ROUTE_7800]) await client.fetchArrivals(route).catch(() => undefined);
      await client.fetchSightings(route07).catch(() => undefined);
      refuseWith({ status: 429, body: "" });
      await client.fetchArrivals(route07).catch(() => undefined);
      jest.setSystemTime(new Date("2026-11-03T04:01:00Z"));
      refuseWith(gateway.noKey);
      await client.fetchArrivals(route07).catch(() => undefined);
    } finally {
      jest.useRealTimers();
    }

    // Assert
    expect(linesOf("bus.topis.key_refused")).toEqual([
      { event: "bus.topis.key_refused", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 },
      { event: "bus.topis.key_refused", operation: "getBusPosByRtidList", code: "07", suppressed: 0 },
      { event: "bus.topis.key_refused", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 1 },
    ]);
    expect(linesOf("bus.topis.quota_exceeded")).toEqual([{ event: "bus.topis.quota_exceeded", operation: "getArrInfoByRouteAllList", code: "07", suppressed: 0 }]);
  });
});

describe("BusRealtimeJongroClient.fetchArrivals service hours", () => {
  it("keeps each captured row's headway and its station's first and last run, a last run after midnight on the next day", async () => {
    // Arrange
    respond(serviceHoursFixture.gyeonggi7800);

    // Act
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals({ code: "7800", busRouteId: "200000150" });

    // Assert
    expect(arrivals.map(({ sequence, term, firstTm, lastTm }) => [sequence, term, firstTm, lastTm])).toEqual([
      ["1", 10, undefined, undefined],
      ["24", 10, "2026-10-25T05:37:00+09:00", "2026-10-25T23:21:00+09:00"],
      ["39", 10, "2026-10-25T05:48:00+09:00", "2026-10-25T23:46:00+09:00"],
      ["41", 10, "2026-10-25T05:52:00+09:00", "2026-10-25T23:50:00+09:00"],
      ["58", 10, "2026-10-25T06:26:00+09:00", "2026-10-26T00:23:00+09:00"],
    ]);
  });

  it("leaves out a headway that is no positive number, and adds no key a row without the fields lacks", async () => {
    // Arrange
    const [row] = serviceHoursFixture.jongro08.msgBody.itemList;
    axios.get
      .mockResolvedValueOnce({ data: { ...serviceHoursFixture.jongro08, msgBody: { itemList: [{ ...row, term: "0" }, { ...row, term: "" }] } } })
      .mockResolvedValueOnce({ data: busTypesFixture.arrivals });

    // Act
    const [zero, blank] = await new BusRealtimeJongroClient().fetchArrivals(route07);
    const [withoutFields] = await new BusRealtimeJongroClient().fetchArrivals(route07);

    // Assert
    expect([zero!.term, blank!.term, zero!.firstTm]).toEqual([undefined, undefined, "2026-10-25T06:00:00+09:00"]);
    expect(Object.keys(withoutFields!).filter((key) => ["term", "firstTm", "lastTm"].includes(key))).toEqual([]);
  });
});

describe("BusRealtimeJongroClient over the service-hours capture", () => {
  it.each([["jongro08"], ["gyeonggi7800"]] as const)("reads %s's rows as the docs the journey route tests seed bus_cache with", async (route) => {
    // Arrange
    respond(serviceHoursFixture[route]);

    // Act
    const arrivals = await new BusRealtimeJongroClient().fetchArrivals({ code: route, busRouteId: "0" });

    // Assert
    expect(arrivals).toEqual(serviceHoursDocs(route));
  });
});
