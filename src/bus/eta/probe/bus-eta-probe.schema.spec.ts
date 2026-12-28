import fs from "fs";
import path from "path";
import { topisPosition, topisPositionList } from "./bus-eta-probe.schema";

const CAPTURED: { msgBody: { itemList: Array<Record<string, unknown>> } } = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../../../../__tests__/nest/bus/fixtures/topis-buspos-rtid-5005.json"), "utf8"),
);
const capturedBus = (): Record<string, unknown> => ({ ...CAPTURED.msgBody.itemList[0]! });

describe("topisPosition", () => {
  it("parses a captured bus: numbers from strings, and dataTm as KST wall time", () => {
    const parsed = topisPosition.parse(capturedBus());

    expect(parsed).toEqual({
      vehId: "228000155",
      gpsX: 127.215442,
      gpsY: 37.228304,
      sectOrd: 6,
      dataTm: new Date("2026-10-17T03:23:11.000Z"),
    });
  });

  it("passes every captured bus", () => {
    const results = CAPTURED.msgBody.itemList.map((bus) => topisPosition.safeParse(bus).success);

    expect(results).toEqual([true, true, true]);
  });

  it.each(Object.keys(topisPosition.shape))("fails a bus without %s at that field", (field) => {
    const bus = capturedBus();
    delete bus[field];

    const result = topisPosition.safeParse(bus);

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });

  it.each([
    ["dataTm", "20261317122311"],
    ["dataTm", "2026-10-17 12:23"],
    ["gpsX", ""],
    ["sectOrd", "6.5"],
  ])("fails %s %j", (field, value) => {
    const bus = { ...capturedBus(), [field]: value };

    const result = topisPosition.safeParse(bus);

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([[field]]);
  });
});

describe("topisPositionList", () => {
  it.each([
    ["the captured list", CAPTURED],
    ["no result, with itemList null", { msgHeader: { headerCd: "4" }, msgBody: { itemList: null } }],
    ["one bus as an object, not a list", { msgHeader: { headerCd: "0" }, msgBody: { itemList: capturedBus() } }],
  ])("passes %s", (_case, body) => {
    expect(topisPositionList.safeParse(body).success).toBe(true);
  });

  it("fails an answer with no header code", () => {
    const result = topisPositionList.safeParse({ msgBody: { itemList: [] } });

    expect(result.error?.issues.map((issue) => issue.path)).toEqual([["msgHeader"]]);
  });
});

describe("topisPosition on a dataTm that names no instant", () => {
  it.each(["20260230120000", "2026101712231", "", " 20261017122311"])("fails %j, saying the shape it wants", (dataTm) => {
    const result = topisPosition.safeParse({ ...capturedBus(), dataTm });

    expect(result.error?.issues.map((issue) => ({ path: issue.path, code: issue.code, message: issue.message }))).toEqual([{ path: ["dataTm"], code: "custom", message: "must be yyyyMMddHHmmss" }]);
  });
});
