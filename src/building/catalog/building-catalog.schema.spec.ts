import { storedFacilities } from "../../../__tests__/helpers/building/facilities";
import { buildingListQuery, connectionEnds, facilitySummary, skkuIdParam } from "./building-catalog.schema";

describe("building catalog schemas", () => {
  it("read campus as optional, an empty value as absent", () => {
    expect(buildingListQuery.parse({})).toEqual({ campus: undefined });
    expect(buildingListQuery.parse({ campus: "" })).toEqual({ campus: undefined });
    expect(buildingListQuery.parse({ campus: "nsc", other: "x" })).toEqual({ campus: "nsc" });
    expect(buildingListQuery.safeParse({ campus: ["hssc", "nsc"] }).success).toBe(false);
  });

  it.each([
    ["1", 1],
    ["12abc", 12],
    ["1.9", 1],
    [" 7", 7],
  ])("read skkuId %j with parseInt as %d", (raw, id) => {
    expect(skkuIdParam.parse(raw)).toBe(id);
  });

  it.each(["0", "-3", "abc", "", "0x10"])("reject skkuId %j", (raw) => {
    const result = skkuIdParam.safeParse(raw);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("skkuId must be a positive integer");
  });
});

describe("skkuIdParam at the safe-integer limit", () => {
  it("reads the largest safe integer as itself", () => {
    expect(skkuIdParam.parse("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([
    ["an id too long for a double, which parseInt reads as Infinity", "9".repeat(400)],
    ["2^53 + 1, which parseInt rounds to 2^53", "9007199254740993"],
  ])("rejects %s", (_case, raw) => {
    const result = skkuIdParam.safeParse(raw);

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("skkuId must be a positive integer");
  });
});

describe("connectionEnds", () => {
  const CONNECTION = { a: { skkuId: 2, floor: { ko: "2층", en: "2F" } }, b: { skkuId: 3, floor: { ko: "3층", en: "3F" } } };

  it("parses a seeded connection as stored, extra fields kept", () => {
    const stored = { ...CONNECTION, a: { ...CONNECTION.a, floor: { ...CONNECTION.a.floor, zh: "2楼" }, note: "x" } };

    expect(connectionEnds.parse(stored)).toEqual(stored);
  });

  it.each(Object.keys(connectionEnds.shape))("rejects a connection without %s", (end) => {
    const connection: Record<string, unknown> = { ...CONNECTION };
    delete connection[end];

    expect(connectionEnds.safeParse(connection).success).toBe(false);
  });

  it.each([
    ["an end without skkuId", { ...CONNECTION, a: { floor: CONNECTION.a.floor } }],
    ["an end whose skkuId is not a positive integer", { ...CONNECTION, b: { ...CONNECTION.b, skkuId: 0 } }],
    ["an end without a floor", { ...CONNECTION, a: { skkuId: 2 } }],
    ["a floor without English", { ...CONNECTION, b: { ...CONNECTION.b, floor: { ko: "3층" } } }],
  ])("rejects %s", (_case, stored) => {
    expect(connectionEnds.safeParse(stored).success).toBe(false);
  });
});

describe("connectionEnds against what scripts/seed-connections.js writes", () => {
  const { CONNECTIONS, toConnectionDoc } = require("../../../scripts/lib/connections-seed");
  const SEEDED: Array<[string, unknown]> = CONNECTIONS.map((row: { a: string; b: string }) => [`${row.a} ↔ ${row.b}`, row]);

  it.each(SEEDED)(
    "parses the seeded %s as written",
    (_name, row) => {
      const written = toConnectionDoc(row, 10, 11);

      expect(connectionEnds.parse(written)).toEqual({ a: written.a, b: written.b });
    },
  );
});

describe("facilitySummary", () => {
  it("keeps the five fields the detail serves of the row the crawler wrote, and no other", () => {
    const { facility } = storedFacilities();

    const summary = facilitySummary.parse(facility);

    expect(summary).toEqual({
      _id: "10202037",
      name: { ko: "서브웨이", en: "Subway" },
      category: { ko: "패스트푸드", en: "Fast-food restaurant" },
      floor: { ko: "지하1층", en: "B1" },
      spaceCd: null,
    });
  });

  it("reads a row with no floor as a null floor", () => {
    const withoutFloor: Record<string, unknown> = { ...storedFacilities().facility };
    delete withoutFloor.floor;

    expect(facilitySummary.parse(withoutFloor).floor).toBeNull();
  });

  it.each(Object.keys(facilitySummary.shape).filter((field) => field !== "floor"))("rejects a row without %s", (field) => {
    const facility: Record<string, unknown> = { ...storedFacilities().facility };
    delete facility[field];

    expect(facilitySummary.safeParse(facility).success).toBe(false);
  });
});
