const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../infra/logger", () => mockLogger);

const toArrayFor: Record<string, jest.Mock> = {
  buildings: jest.fn(),
  campus_shapes: jest.fn(),
};
const findFor: Record<string, jest.Mock> = {};
const sortFor: Record<string, jest.Mock> = {};
for (const name of Object.keys(toArrayFor)) {
  sortFor[name] = jest.fn(() => ({ toArray: toArrayFor[name] }));
  findFor[name] = jest.fn(() => ({ sort: sortFor[name] }));
}

const createIndex = jest.fn().mockResolvedValue(undefined);

jest.mock("../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: jest.fn(() => ({
    db: jest.fn(() => ({
      collection: (name: string) => ({
        find: findFor[name],
        createIndex: (keys: unknown, options?: unknown) =>
          createIndex(name, keys, ...(options === undefined ? [] : [options])),
      }),
    })),
  })),
}));

import { storedBuilding } from "../../__tests__/helpers/building/buildings";
import { BuildingRepository } from "./building.repository";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";

const HSSC = storedBuilding({ _id: 1, buildNo: "101", campus: "hssc", name: { ko: "600주년기념관", en: "600th Anniversary Hall" } });
const NSC = storedBuilding({ _id: 2, buildNo: null, campus: "nsc", name: { ko: "정문", en: "Main Gate" } });
const RING = [
  [126.9944, 37.5873],
  [126.9954, 37.5873],
  [126.9954, 37.5883],
  [126.9944, 37.5883],
  [126.9944, 37.5873],
];
const SHAPE = {
  _id: "wall",
  campus: "hssc",
  layerId: "building_labels",
  geometry: { type: "Polygon", coordinates: [RING] },
  title: { ko: "담장", en: "Wall" },
  subtitle: null,
  skkuId: null,
  order: 1,
};
const FIVE_MIN = 5 * 60 * 1000;

let repository = new BuildingRepository();
const { listBuildings, listCampusShapes } = {
  listBuildings: (...args: Parameters<BuildingRepository["listBuildings"]>) =>
    repository.listBuildings(...args),
  listCampusShapes: () => repository.listCampusShapes(),
};

let clock = 1_000_000;
beforeEach(() => {
  jest.clearAllMocks();
  repository = new BuildingRepository();
  clock = 1_000_000;
  jest.spyOn(Date, "now").mockImplementation(() => clock);
  toArrayFor.buildings!.mockResolvedValue([HSSC, NSC]);
  toArrayFor.campus_shapes!.mockResolvedValue([SHAPE]);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe("BuildingRepository.listBuildings", () => {
  it("scans once for concurrent requests, and filters the cached list by campus", async () => {
    const [all, hssc, nsc] = await Promise.all([
      listBuildings(),
      listBuildings("hssc"),
      listBuildings("nsc"),
    ]);

    expect(all).toEqual([HSSC, NSC]);
    expect(hssc).toEqual([HSSC]);
    expect(nsc).toEqual([NSC]);
    expect(findFor.buildings).toHaveBeenCalledTimes(1);
    expect(findFor.buildings!.mock.calls[0]![1]).toMatchObject({
      maxTimeMS: HOT_READ_MAX_TIME_MS,
    });
  });

  it("re-reads once the TTL has passed", async () => {
    await listBuildings();
    clock += FIVE_MIN;

    await listBuildings();

    expect(findFor.buildings).toHaveBeenCalledTimes(2);
  });

  it("still surfaces a failed read, which is what marks the overlay degraded", async () => {
    await listBuildings();
    toArrayFor.buildings!.mockRejectedValue(new Error("mongo down"));
    clock += FIVE_MIN;

    await expect(listBuildings()).rejects.toThrow("mongo down");
  });

  it("leaves out a building that does not parse, logs it, and keeps the rest", async () => {
    toArrayFor.buildings!.mockResolvedValue([HSSC, { ...NSC, _id: 3, location: null }, { ...NSC, _id: 0 }, NSC]);

    const buildings = await listBuildings();

    expect(buildings).toEqual([HSSC, NSC]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { event: "building.buildings.invalid", count: 2, invalid: ["3: location", "0: _id"], suppressed: 0 },
      expect.any(String),
    );
  });

  it("derives displayNo from buildNo and drops the writer's bookkeeping", async () => {
    const stored = { ...HSSC, displayNo: "stale", sync: { listAt: new Date(0) }, enrichVersion: 1, extensions: {} };
    toArrayFor.buildings!.mockResolvedValue([stored]);

    const [building] = await listBuildings();

    expect(building).toEqual(HSSC);
    expect(building?.displayNo).toBe("1");
  });
});

describe("the reads' query objects", () => {
  it("reads every building with only the fields it serves, in _id order", async () => {
    await listBuildings();

    expect(findFor.buildings!.mock.calls[0]).toEqual([
      {},
      {
        projection: {
          _id: 1,
          buildNo: 1,
          type: 1,
          campus: 1,
          name: 1,
          description: 1,
          location: 1,
          image: 1,
          attachments: 1,
          accessibility: 1,
          skkuCreatedAt: 1,
          skkuUpdatedAt: 1,
          updatedAt: 1,
        },
        maxTimeMS: HOT_READ_MAX_TIME_MS,
      },
    ]);
    expect(sortFor.buildings!.mock.calls[0]).toEqual([{ _id: 1 }]);
  });

  it("reads the campus shapes in their drawing order", async () => {
    await listCampusShapes();

    expect(sortFor.campus_shapes!.mock.calls[0]).toEqual([{ order: 1, _id: 1 }]);
  });
});

describe("BuildingRepository.listCampusShapes", () => {
  it("is cached like the buildings", async () => {
    await Promise.all([listCampusShapes(), listCampusShapes()]);
    await listCampusShapes();

    expect(findFor.campus_shapes).toHaveBeenCalledTimes(1);
    expect(findFor.campus_shapes!.mock.calls[0]).toEqual([
      {},
      {
        projection: {
          _id: 1,
          campus: 1,
          layerId: 1,
          geometry: 1,
          title: 1,
          subtitle: 1,
          skkuId: 1,
          order: 1,
        },
        maxTimeMS: HOT_READ_MAX_TIME_MS,
      },
    ]);
  });

  it("leaves out a shape that does not parse, logs it, and keeps the rest", async () => {
    toArrayFor.campus_shapes!.mockResolvedValue([
      SHAPE,
      { ...SHAPE, _id: "broken-ring", geometry: { type: "Polygon", coordinates: [null] } },
      { ...SHAPE, _id: "string-id", skkuId: "12" },
      { ...SHAPE, _id: "extra", updatedAt: new Date(0), note: "ignored" },
    ]);

    await expect(listCampusShapes()).resolves.toEqual([SHAPE, { ...SHAPE, _id: "extra" }]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "building.campus_shapes.invalid",
        count: 2,
        invalid: ["broken-ring: geometry", "string-id: skkuId"],
      }),
      expect.any(String),
    );
  });

  it("serves the last good shapes when a re-read fails, with a warning", async () => {
    await listCampusShapes();
    toArrayFor.campus_shapes!.mockRejectedValue(new Error("mongo down"));
    clock += FIVE_MIN;

    await expect(listCampusShapes()).resolves.toEqual([SHAPE]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
  });
});

describe("BuildingRepository.onModuleInit", () => {
  it("creates a 2dsphere on campus_shapes.geometry — the insert-time ring guard", async () => {
    await repository.onModuleInit();

    expect(createIndex).toHaveBeenCalledWith("campus_shapes", {
      geometry: "2dsphere",
    });
  });

  it("covers the one read there is, rather than a filter nothing uses", async () => {
    await repository.onModuleInit();

    expect(createIndex).toHaveBeenCalledWith("campus_shapes", { order: 1, _id: 1 });
    expect(createIndex).not.toHaveBeenCalledWith("campus_shapes", { campus: 1 });
  });

  it("creates no index on another collection", async () => {
    await repository.onModuleInit();

    expect(createIndex.mock.calls.map(([collection]) => collection)).toEqual(["campus_shapes", "campus_shapes"]);
  });

  it("ensures the indexes and logs it", async () => {
    await expect(repository.onModuleInit()).resolves.toBeUndefined();
    expect(createIndex).toHaveBeenCalled();
    expect(mockLogger.info).toHaveBeenCalledWith({ event: "building.indexes.ensured" }, expect.any(String));
  });

  it("swallows an index failure (warn-and-continue, no throw)", async () => {
    createIndex.mockRejectedValueOnce(new Error("no db"));

    await expect(repository.onModuleInit()).resolves.toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: "building.indexes.failed" }),
      expect.any(String),
    );
  });
});
