import fs from "fs";
import path from "path";
import { topisRouteInfoAnswer, topisRoutePoint, topisRouteStation, topisRouteStationRow } from "./bus-route-path.schema";

type Answer = { msgBody: { itemList: Array<Record<string, unknown>> } };
const read = (name: string): Answer => JSON.parse(fs.readFileSync(path.join(__dirname, "../../../__tests__/nest/bus/fixtures", name), "utf8"));
const PATH_ANSWER = read("topis-route-path-jongro07.json");
const STATIONS_ANSWER = read("topis-route-stations-jongro07.json");

describe("topisRoutePoint", () => {
  it("parses a captured point's number and coordinates from strings", () => {
    const parsed = topisRoutePoint.parse(PATH_ANSWER.msgBody.itemList[0]);

    expect(parsed).toEqual({ no: 1, gpsX: 126.9921543446, gpsY: 37.5881571127 });
  });

  it("passes every captured point", () => {
    expect(PATH_ANSWER.msgBody.itemList.every((point) => topisRoutePoint.safeParse(point).success)).toBe(true);
  });

  it.each(Object.keys(topisRoutePoint.shape))("fails a point without %s at that field", (field) => {
    const point = { ...PATH_ANSWER.msgBody.itemList[0]! };
    delete point[field];

    expect(topisRoutePoint.safeParse(point).error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });

  it.each([
    ["gpsX", ""],
    ["gpsY", "37.58N"],
    ["no", "1.5"],
  ])("fails %s %j", (field, value) => {
    expect(topisRoutePoint.safeParse({ ...PATH_ANSWER.msgBody.itemList[0], [field]: value }).success).toBe(false);
  });
});

describe("topisRouteStation", () => {
  it("parses the captured turnaround station", () => {
    const parsed = topisRouteStation.parse(STATIONS_ANSWER.msgBody.itemList[2]);

    expect(parsed).toEqual({ station: "100900028", arsId: expect.any(String), stationNm: "방송통신대앞", seq: 13, gpsX: expect.any(Number), gpsY: expect.any(Number), transYn: "Y" });
  });

  it("passes every captured station, the one whose times read \":\" included", () => {
    expect(STATIONS_ANSWER.msgBody.itemList.every((station) => topisRouteStation.safeParse(station).success)).toBe(true);
  });

  it.each(Object.keys(topisRouteStation.shape))("fails a station without %s at that field", (field) => {
    const station = { ...STATIONS_ANSWER.msgBody.itemList[0]! };
    delete station[field];

    expect(topisRouteStation.safeParse(station).error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });
});

describe("topisRouteStationRow", () => {
  it("keeps each captured station's direction: the outbound terminal up to the turnaround, the inbound one after it", () => {
    const directions = STATIONS_ANSWER.msgBody.itemList.map((row) => [topisRouteStationRow.parse(row).seq, topisRouteStationRow.parse(row).direction]);

    expect(directions).toEqual([
      [1, "이화사거리"],
      [2, "이화사거리"],
      [13, "이화사거리"],
      [22, "성균관대운동장"],
    ]);
  });

  it.each([
    ["without the field", undefined],
    ["with null", null],
    ["with an empty one", ""],
    ["with a blank one", "  "],
  ])("reads a row %s as no direction, keeping the station", (_label, direction) => {
    const row: Record<string, unknown> = { ...STATIONS_ANSWER.msgBody.itemList[0]!, direction };
    if (direction === undefined) delete row.direction;

    const parsed = topisRouteStationRow.safeParse(row);

    expect(parsed.data).toMatchObject({ station: "100900220", direction: null });
  });

  it("trims the direction and fails a row whose direction is not text", () => {
    const padded = topisRouteStationRow.parse({ ...STATIONS_ANSWER.msgBody.itemList[0], direction: " 이화사거리 " });
    const numeric = topisRouteStationRow.safeParse({ ...STATIONS_ANSWER.msgBody.itemList[0], direction: 7 });

    expect(padded.direction).toBe("이화사거리");
    expect(numeric.error?.issues.map((issue) => issue.path)).toEqual([["direction"]]);
  });
});

describe("topisRouteInfoAnswer", () => {
  it("reads the captured header and list", () => {
    const parsed = topisRouteInfoAnswer.parse(PATH_ANSWER);

    expect(parsed.msgHeader.headerCd).toBe("0");
    expect(parsed.msgBody?.itemList).toHaveLength(12);
  });

  it('reads a "no result" answer, whose list is null, and fails one without a header', () => {
    const noResult = topisRouteInfoAnswer.safeParse({ msgHeader: { headerCd: "4", headerMsg: "결과가 없습니다." }, msgBody: { itemList: null } });
    const foreign = topisRouteInfoAnswer.safeParse({ error: "Unauthorized" });

    expect(noResult.success).toBe(true);
    expect(foreign.success).toBe(false);
  });
});
