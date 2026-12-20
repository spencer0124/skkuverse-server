const { parseCampusShapesFile } = require("../../../scripts/lib/campus-shapes-file");

import { CAMPUSES } from "../../../src/building/building.constants";
import { campusShapeDoc } from "../../../src/building/building.schema";

const RING = [
  [126.9944, 37.5873],
  [126.9954, 37.5873],
  [126.9954, 37.5883],
  [126.9944, 37.5883],
  [126.9944, 37.5873],
];

function parse(over: Record<string, unknown> = {}, shapes?: unknown[]) {
  const doc = {
    shapes: shapes ?? [
      {
        id: "bldg-2-footprint",
        campus: "hssc",
        layerId: "building_labels",
        geometry: { type: "Polygon", coordinates: [RING] },
        title: "수선관 외곽",
        skkuId: 2,
        order: 0,
        ...over,
      },
    ],
  };
  return parseCampusShapesFile(JSON.stringify(doc));
}

describe("parseCampusShapesFile", () => {
  it("reads a footprint into a storable document", () => {
    // Act
    const { docs, errors } = parse();

    // Assert
    expect(errors).toEqual([]);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      _id: "bldg-2-footprint",
      campus: "hssc",
      layerId: "building_labels",
      geometry: { type: "Polygon", coordinates: [RING] },
      title: { ko: "수선관 외곽", en: "수선관 외곽" },
      skkuId: 2,
      order: 0,
    });
  });

  it("accepts null skkuId for geometry that is not a building", () => {
    // Act
    const { docs, errors } = parse({ id: "hssc-boundary", skkuId: null });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].skkuId).toBeNull();
  });

  it("refuses an ABSENT skkuId rather than defaulting it", () => {
    // Act
    const { docs, errors } = parse({ skkuId: undefined });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/skkuId must be an integer, or null/);
  });

  it("falls back to Korean when no English title is authored", () => {
    // Act
    const { docs } = parse({ title: { ko: "금잔디" } });

    // Assert
    expect(docs[0].title).toEqual({ ko: "금잔디", en: "금잔디" });
  });

  it("rejects an unknown campus", () => {
    // Act
    const { docs, errors } = parse({ campus: "hsscc" });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/campus must be one of/);
  });

  it("rejects a blank layerId, which would draw nothing and say nothing", () => {
    // Act
    const { docs, errors } = parse({ layerId: "" });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/layerId must be a non-empty string/);
  });

  it("rejects a missing order rather than defaulting it to 0", () => {
    // Act
    const { errors } = parse({ order: undefined });

    // Assert
    expect(errors.join(" ")).toMatch(/order must be a finite number/);
  });

  it("inherits the shared geometry guards", () => {
    // Arrange
    const swapped = RING.map(([lng, lat]) => [lat, lng]);

    // Act
    const { docs, errors } = parse({
      geometry: { type: "Polygon", coordinates: [swapped] },
    });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/is not a longitude|may be swapped/);
  });

  it("rejects a duplicate id instead of silently overwriting its twin", () => {
    // Arrange
    const one = {
      id: "dup",
      campus: "hssc",
      layerId: "building_labels",
      geometry: { type: "Polygon", coordinates: [RING] },
      title: "A",
      skkuId: null,
      order: 0,
    };

    // Act
    const { docs, errors } = parse({}, [one, { ...one, title: "B" }]);

    // Assert
    expect(docs).toHaveLength(1);
    expect(errors.join(" ")).toMatch(/duplicates an earlier id/);
  });

  it("counts rows rather than messages when one shape has several problems", () => {
    // Act
    const { docs } = parse({ campus: "nope", order: undefined, layerId: "" });

    // Assert
    expect(docs).toHaveLength(0);
  });

  it("reports a malformed file rather than throwing", () => {
    // Act & Assert
    expect(parseCampusShapesFile("{not json")).toEqual({
      docs: [],
      errors: [expect.stringContaining("not valid JSON")],
    });
    expect(parseCampusShapesFile("{}")).toEqual({
      docs: [],
      errors: ["shapes must be an array"],
    });
  });

  it("accepts the committed sheet, whatever is in it", () => {
    // Arrange
    const fs = require("fs");
    const path = require("path");
    const real = fs.readFileSync(
      path.join(__dirname, "../../../scripts/data/campus-shapes.json"),
      "utf8",
    );

    // Act & Assert
    expect(parseCampusShapesFile(real).errors).toEqual([]);
  });

  it("writes only documents the server's read schema accepts", () => {
    // Arrange
    const fs = require("fs");
    const path = require("path");
    const real = fs.readFileSync(path.join(__dirname, "../../../scripts/data/campus-shapes.json"), "utf8");

    // Act
    const docs = [
      ...parse().docs,
      ...parse({ skkuId: null, title: { ko: "정문", en: "Main gate" }, subtitle: "인사캠" }).docs,
      ...parseCampusShapesFile(real).docs,
    ];

    // Assert
    expect(docs.length).toBeGreaterThanOrEqual(2);
    for (const doc of docs) expect(campusShapeDoc.safeParse(doc).success).toBe(true);
  });
});

describe("parseCampusShapesFile reads skkuId as the server does", () => {
  it.each([0, -1, Number.MAX_SAFE_INTEGER + 1])(
    "rejects skkuId %p as not a building id and writes nothing",
    (skkuId) => {
      // Act
      const { docs, errors } = parse({ skkuId });

      // Assert
      expect(docs).toHaveLength(0);
      expect(errors).toEqual([
        expect.stringMatching(/^shapes\[0\] \("bldg-2-footprint"\)\.skkuId\b.*positive safe integer/),
      ]);
    },
  );

  it.each([
    [1, true],
    [88, true],
    [null, true],
    [0, false],
    [-1, false],
    [2.5, false],
    [Number.MAX_SAFE_INTEGER + 1, false],
    ["2", false],
  ])("gives skkuId %p the verdict campusShapeDoc gives it (accepted: %p)", (skkuId, accepted) => {
    // Arrange
    const stored = { ...parse().docs[0], skkuId };

    // Act
    const imported = parse({ skkuId }).docs.length === 1;
    const served = campusShapeDoc.safeParse(stored).success;

    // Assert
    expect({ imported, served }).toEqual({ imported: accepted, served: accepted });
  });
});

describe("parseCampusShapesFile reads campus as the server does", () => {
  it.each<[unknown, boolean]>([
    ...CAMPUSES.map((campus): [unknown, boolean] => [campus, true]),
    ...CAMPUSES.map((campus): [unknown, boolean] => [campus.toUpperCase(), false]),
    ...CAMPUSES.map((campus): [unknown, boolean] => [`${campus} `, false]),
    ["", false],
    ["seoul", false],
    [null, false],
  ])("gives campus %p the verdict campusShapeDoc gives it (accepted: %p)", (campus, accepted) => {
    // Arrange
    const stored = { ...parse().docs[0], campus };

    // Act
    const imported = parse({ campus }).docs.length === 1;
    const served = campusShapeDoc.safeParse(stored).success;

    // Assert
    expect({ imported, served }).toEqual({ imported: accepted, served: accepted });
  });

  it("lists exactly the server's campuses when it rejects one", () => {
    // Act
    const { errors } = parse({ campus: "seoul" });
    const listed = (errors as string[]).map((e) => /\.campus must be one of \[(.*)\]$/.exec(e)?.[1]);

    // Assert
    expect(listed).toHaveLength(1);
    expect(listed[0]?.split(", ").sort()).toEqual([...CAMPUSES].sort());
  });
});
