const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

const mockListAllBuildings = jest.fn();
const mockListAllCampusShapes = jest.fn();
const source = { listAllBuildings: mockListAllBuildings, listAllCampusShapes: mockListAllCampusShapes };

import type { BuildingService } from "../../building/building.service";
import { MapCampusService } from "./map-campus.service";
import { logText } from "../../../__tests__/helpers/log-text";

const getCampusOverlays = (from: typeof source) =>
  new MapCampusService(from as unknown as BuildingService).getCampusOverlays();

const RING: [number, number][] = [
  [126.9704, 37.2901],
  [126.9714, 37.2901],
  [126.9714, 37.2911],
  [126.9704, 37.2911],
  [126.9704, 37.2901],
];

function shape(over: Record<string, unknown> = {}) {
  return {
    _id: "bldg-2-footprint",
    campus: "hssc",
    layerId: "building_labels",
    geometry: { type: "Polygon", coordinates: [RING] },
    title: { ko: "수선관 외곽", en: "Suseon Hall Footprint" },
    skkuId: 2,
    order: 0,
    updatedAt: new Date(),
    ...over,
  };
}

function building(over: Record<string, unknown> = {}) {
  return {
    _id: 2,
    buildNo: "1",
    displayNo: "1",
    type: "building",
    campus: "hssc",
    name: { ko: "수선관", en: "Suseon Hall" },
    description: { ko: "", en: "" },
    location: { type: "Point", coordinates: [126.994479, 37.587361] },
    image: null,
    accessibility: null,
    ...over,
  };
}

describe("MapCampusService.getCampusOverlays", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListAllCampusShapes.mockResolvedValue([]);
  });

  it("emits one marker per layer for a building that has a number", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers.map((m) => m.layerId).sort()).toEqual([
      "building_labels",
      "building_numbers",
    ]);
  });

  it("puts the number in text for one layer and the name in the other", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);
    const numbers = markers.find((m) => m.layerId === "building_numbers")!;
    const labels = markers.find((m) => m.layerId === "building_labels")!;

    // Assert
    expect(numbers.text).toEqual({ ko: "1", en: "1" });
    expect(labels.text).toEqual({ ko: "수선관", en: "Suseon Hall" });
  });

  it("un-swaps the GeoJSON coordinate pair", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers[0]!.geometry).toEqual({
      type: "Point",
      coordinates: [126.994479, 37.587361],
    });
  });

  it("addresses a building through the same tap envelope a booth uses", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building({ _id: 42 })]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers[0]!.tap).toEqual({ kind: "skku_building", placeId: "42" });
    expect(typeof (markers[0]!.tap as { placeId: string }).placeId).toBe("string");
  });

  it("gives every building an empty window list, meaning always open", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers.every((m) => m.hours.length === 0)).toBe(true);
  });

  it("fills the booth-shaped half of the shared schema with stated emptiness", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    for (const m of markers) {
      expect(m.subtitle).toBeNull();
      expect(m.fields).toEqual([]);
      expect(m.actions).toEqual([]);
      expect(m.order).toBe(0);
      expect(m.kind).toBe("marker");
      if (m.kind === "marker") expect(m.pinPriority).toBe(0);
    }
  });

  it("omits a building with no number from the numbers layer only", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building({ displayNo: null })]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers).toHaveLength(1);
    expect(markers[0]!.layerId).toBe("building_labels");
  });

  it("falls back to Korean when the English name is the EMPTY STRING", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([
      building({ name: { ko: "수선관", en: "" } }),
    ]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);
    const labels = markers.find((m) => m.layerId === "building_labels")!;

    // Assert
    expect(labels.text).toEqual({ ko: "수선관", en: "수선관" });
  });

  it("projects every building, not just the first", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([
      building({ _id: 1, displayNo: "1", name: { ko: "가", en: "A" } }),
      building({ _id: 2, displayNo: "2", name: { ko: "나", en: "B" } }),
      building({ _id: 3, displayNo: null, name: { ko: "다", en: "C" } }),
    ]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers).toHaveLength(5);
    expect(markers.filter((m) => m.layerId === "building_numbers")).toHaveLength(2);
    expect(markers.filter((m) => m.layerId === "building_labels")).toHaveLength(3);
    expect(new Set(markers.map((m) => m.id))).toEqual(new Set(["1", "2", "3"]));
  });

  it("drops a building with no name from the labels layer", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([
      building({ name: { ko: "", en: "" } }),
    ]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(markers.map((m) => m.layerId)).toEqual(["building_numbers"]);
  });

  it("drops a building whose coordinates failed to parse", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([
      building({ _id: 1 }),
      building({ _id: 2, location: { type: "Point", coordinates: [NaN, NaN] } }),
    ]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(new Set(markers.map((m) => m.id))).toEqual(new Set(["1"]));
    expect(
      markers.every((m) => m.geometry.coordinates.flat(2).every(Number.isFinite)),
    ).toBe(true);
  });

  it("flags the live path as not degraded", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building()]);

    // Act
    const { degraded } = await getCampusOverlays(source);

    // Assert
    expect(degraded).toBe(false);
  });

  it("serves the empty-DB fallback in the same shape as the live path", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([]);

    // Act
    const { overlays: markers, degraded } = await getCampusOverlays(source);

    // Assert
    expect(degraded).toBe(true);

    expect(markers.length).toBeGreaterThan(0);
    for (const m of markers) {
      expect(typeof m.id).toBe("string");
      expect(["building_numbers", "building_labels"]).toContain(m.layerId);
      expect(typeof m.text.ko).toBe("string");
      expect(m.text.ko.length).toBeGreaterThan(0);
      expect(m.tap).toBeNull();
      expect(m.hours).toEqual([]);
      const [lng, lat] = m.geometry.coordinates as [number, number];
      expect(Math.abs(lat!)).toBeLessThanOrEqual(90);
      expect(Math.abs(lng!)).toBeLessThanOrEqual(180);
    }
  });

  it("keeps ids stable across the two layers of one building", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([building({ _id: 7 })]);

    // Act
    const { overlays: markers } = await getCampusOverlays(source);

    // Assert
    expect(new Set(markers.map((m) => m.id))).toEqual(new Set(["7"]));
  });

  it("serves both building layers in one response, the fallback flagged degraded, with no buildings", async () => {
    // Arrange
    mockListAllBuildings.mockResolvedValue([]);

    // Act
    const { overlays: markers, degraded } = await getCampusOverlays(source);

    // Assert
    expect(degraded).toBe(true);

    expect(markers.length).toBeGreaterThan(0);
    expect(new Set(markers.map((m) => m.layerId))).toEqual(
      new Set(["building_numbers", "building_labels"]),
    );
    expect(markers[0]).not.toHaveProperty("displayNo");
    expect(markers[0]).not.toHaveProperty("skkuId");
  });
});

describe("MapCampusService.getCampusOverlays — hand-authored campus geometry", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockListAllBuildings.mockResolvedValue([building()]);
  });

  it("serves a footprint beside the building pins, in one collection", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape()]);

    // Act
    const { overlays } = await getCampusOverlays(source);

    // Assert
    expect(overlays.map((o) => o.kind).sort()).toEqual([
      "marker",
      "marker",
      "polygon",
    ]);
  });

  it("passes the stored ring through untouched, in GeoJSON order", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape()]);

    // Act
    const { overlays } = await getCampusOverlays(source);
    const polygon = overlays.find((o) => o.kind === "polygon")!;

    // Assert
    expect(polygon.geometry).toEqual({ type: "Polygon", coordinates: [RING] });
  });

  it("derives kind from the stored geometry rather than a second field", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([
      shape({ _id: "path-1", geometry: { type: "LineString", coordinates: RING } }),
    ]);

    // Act
    const { overlays } = await getCampusOverlays(source);

    // Assert
    expect(overlays.find((o) => o.id === "path-1")!.kind).toBe("path");
  });

  it("addresses a footprint through the same tap envelope its number pin uses", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape()]);

    // Act
    const { overlays } = await getCampusOverlays(source);
    const polygon = overlays.find((o) => o.kind === "polygon")!;

    // Assert
    expect(polygon.tap).toEqual({ kind: "skku_building", placeId: "2" });
  });

  it("leaves geometry that is not a building inert rather than tappable", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape({ skkuId: null })]);

    // Act
    const { overlays } = await getCampusOverlays(source);

    // Assert
    expect(overlays.find((o) => o.kind === "polygon")!.tap).toBeNull();
  });

  it("fills the booth-shaped half of the schema with stated emptiness", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape()]);

    // Act
    const { overlays } = await getCampusOverlays(source);
    const polygon = overlays.find((o) => o.kind === "polygon")!;

    // Assert
    expect(polygon.hours).toEqual([]);
    expect(polygon.fields).toEqual([]);
    expect(polygon.actions).toEqual([]);
    expect(polygon.subtitle).toBeNull();
  });

  it("drops a shape naming no base layer, and says which one", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([shape({ layerId: "typo_layer" })]);

    // Act
    const { overlays } = await getCampusOverlays(source);

    // Assert
    expect(overlays.every((o) => o.kind === "marker")).toBe(true);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("typo_layer");
  });

  it("skips a structurally broken ring rather than blanking the campus", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue([
      shape({ geometry: { type: "Polygon", coordinates: [null] } }),
    ]);

    // Act
    const { overlays, degraded } = await getCampusOverlays(source);

    // Assert
    expect(overlays).toHaveLength(2);
    expect(overlays.every((o) => o.kind === "marker")).toBe(true);
    expect(degraded).toBe(false);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("not drawable");
  });

  it("keeps serving the buildings when the PROJECTION throws, not just the read", async () => {
    // Arrange
    mockListAllCampusShapes.mockResolvedValue({
      length: 1,
    } as never);

    // Act
    const { overlays, degraded } = await getCampusOverlays(source);

    // Assert
    expect(overlays).toHaveLength(2);
    expect(degraded).toBe(false);
  });

  it("keeps serving the buildings when the shapes read fails", async () => {
    // Arrange
    mockListAllCampusShapes.mockRejectedValue(new Error("atlas hiccup"));

    // Act
    const { overlays, degraded } = await getCampusOverlays(source);

    // Assert
    expect(overlays).toHaveLength(2);
    expect(degraded).toBe(false);
  });
});
