// docs/decisions/0004-strict-config-pre-deploy-dry-load.md

const findOne = jest.fn();
const toArray = jest.fn();
const find = jest.fn((_filter?: unknown) => ({ toArray }));
const createIndex = jest.fn().mockResolvedValue(undefined);

function collectionFor(name: string) {
  return {
    findOne,
    find,
    createIndex: (keys: unknown, options?: unknown) =>
      createIndex(name, keys, ...(options === undefined ? [] : [options])),
  };
}

jest.mock("../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: jest.fn(() => ({
    db: jest.fn(() => ({ collection: (name: string) => collectionFor(name) })),
  })),
}));

const mockLogger = {
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
};
jest.mock("../infra/logger", () => mockLogger);

import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import { MapRepository } from "./map.repository";
import { logText } from "../../__tests__/helpers/log-text";

const NOW = new Date("2026-09-16T09:00:00.000Z");

const POINT = { type: "Point", coordinates: [126.971747, 37.294452] };
const PLACE = {
  _id: "eskara-2026-booth-01",
  campus: "nsc",
  category: "booth",
  location: POINT,
  title: { ko: "우끼끼친" },
  hours: [{ startAt: new Date("2026-10-01T09:00:00.000Z"), endAt: null }],
  fields: [],
  actions: [],
  order: 10,
};

const repository = new MapRepository();
const findActiveActivation = (now: Date) => repository.findActiveActivation(now);
const listPlacesByLayerSetId = (layerSetId: string) => repository.listPlacesByLayerSetId(layerSetId);
const listPlacesWithDetailByLayerSetId = (layerSetId: string) => repository.listPlacesWithDetailByLayerSetId(layerSetId);

function indexSpecs(): string[] {
  return createIndex.mock.calls.map((c) => JSON.stringify(c));
}

beforeEach(() => {
  jest.clearAllMocks();
  createIndex.mockResolvedValue(undefined);
  toArray.mockResolvedValue([]);
  findOne.mockResolvedValue(null);
});

describe("MapRepository.onModuleInit", () => {
  it("creates every index the contract lists", async () => {
    // Act
    await new MapRepository().onModuleInit();

    // Assert
    expect(createIndex).toHaveBeenCalledTimes(3);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("indexes places for the marker scan and validates coordinates with 2dsphere", async () => {
    // Act
    await repository.onModuleInit();
    const specs = indexSpecs();

    // Assert
    expect(specs).toContain(JSON.stringify(["places", { layerSetId: 1 }]));
    expect(specs).toContain(JSON.stringify(["places", { location: "2dsphere" }]));
  });

  it("creates no session index, because there are no sessions", async () => {
    // Act
    await repository.onModuleInit();
    const specs = indexSpecs().join("|");

    // Assert
    expect(specs).not.toContain("deletedAt");
    expect(specs).not.toContain("placeId");
    expect(specs).not.toContain("dayIndex");
    expect(specs).not.toContain("startAt");
  });

  it("indexes activations to cover the liveness filter AND its sort", async () => {
    // Act
    await repository.onModuleInit();

    // Assert
    expect(indexSpecs()).toContain(
      JSON.stringify(["activations", { enabled: 1, activeFrom: -1 }]),
    );
  });

  it("creates no snapshot index, because there are no snapshots", async () => {
    // Act
    await repository.onModuleInit();
    const specs = indexSpecs().join("|");

    // Assert
    expect(specs).not.toContain("version");
    expect(specs).not.toContain("gcAt");
  });

  it("warns and continues when index creation fails", async () => {
    // Arrange
    createIndex.mockRejectedValue(new Error("Atlas is having a moment"));

    // Act & Assert
    await expect(new MapRepository().onModuleInit()).resolves.toBeUndefined();
    expect(mockLogger.warn).toHaveBeenCalled();
  });
});

describe("MapRepository.findActiveActivation", () => {
  it("requires enabled AND a window containing now, treating null as unbounded", async () => {
    // Act
    await findActiveActivation(NOW);

    // Assert
    expect(findOne.mock.calls[0]![0]).toEqual({
      enabled: true,
      $and: [
        { $or: [{ activeFrom: null }, { activeFrom: { $lte: NOW } }] },
        { $or: [{ activeUntil: null }, { activeUntil: { $gt: NOW } }] },
      ],
    });
  });

  it("sorts deterministically so replicas cannot disagree", async () => {
    // Act
    await findActiveActivation(NOW);

    // Assert
    expect(findOne.mock.calls[0]![1]).toEqual({
      projection: { _id: 1, activeUntil: 1 },
      sort: { activeFrom: -1, _id: 1 },
      maxTimeMS: HOT_READ_MAX_TIME_MS,
    });
  });

  it("reads the live activation's id and end, an absent end as none", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: "eskara-2026" });

    // Act & Assert
    await expect(findActiveActivation(NOW)).resolves.toEqual({ _id: "eskara-2026", activeUntil: null });
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("reads an activation that does not parse as none, and logs it once an hour", async () => {
    // Arrange
    findOne.mockResolvedValue({ _id: { $oid: "652f00000000000000000001" }, activeUntil: null });
    const fresh = new MapRepository();

    // Act
    const first = await fresh.findActiveActivation(NOW);
    await fresh.findActiveActivation(NOW);

    // Assert
    expect(first).toBeNull();
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn.mock.calls[0]?.[0]).toMatchObject({ event: "map.eventmap.activation_invalid" });
  });
});

describe("MapRepository.listPlacesByLayerSetId", () => {
  it("reads one layer set's places, with no lifecycle filter, under the hot-read bound", async () => {
    // Act
    await listPlacesByLayerSetId("eskara-2026");

    // Assert
    expect(find.mock.calls).toEqual([
      [
        { layerSetId: "eskara-2026" },
        {
          projection: {
            _id: 1,
            campus: 1,
            category: 1,
            location: 1,
            title: 1,
            subtitle: 1,
            hours: 1,
            fields: 1,
            actions: 1,
            order: 1,
            facets: 1,
            orderByOption: 1,
          },
          maxTimeMS: HOT_READ_MAX_TIME_MS,
        },
      ],
    ]);
  });

  it("skips a legacy document from the pre-collapse schema, and logs the count", async () => {
    // Arrange
    const legacy = { _id: "nsc-daybooth-01", campus: "nsc", name: { ko: "주간부스 1번" }, location: POINT };
    toArray.mockResolvedValue([legacy, PLACE]);

    // Act
    const places = await listPlacesByLayerSetId("eskara-2026");

    // Assert
    expect(places.map((p) => p._id)).toEqual(["eskara-2026-booth-01"]);
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(logText(mockLogger.warn.mock.calls[0])).toMatch(/1/);
  });

  it("skips a geometry this build has no renderer for, and says the place is not renderable", async () => {
    // Arrange
    const multi = { ...PLACE, _id: "eskara-2026-bad-01", location: { type: "MultiPolygon", coordinates: [] } };
    toArray.mockResolvedValue([PLACE, multi]);

    // Act
    const places = await listPlacesByLayerSetId("eskara-2026");

    // Assert
    expect(places).toHaveLength(1);
    expect(logText(mockLogger.warn.mock.calls.at(-1))).toMatch(/not renderable/);
  });

  it("keeps a renderable place as stored", async () => {
    // Arrange
    toArray.mockResolvedValue([PLACE]);

    // Act & Assert
    await expect(listPlacesByLayerSetId("eskara-2026")).resolves.toEqual([PLACE]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });
});

describe("MapRepository.listPlacesWithDetailByLayerSetId", () => {
  it("reads only the places of one layer set that carry a sheet", async () => {
    // Act
    await listPlacesWithDetailByLayerSetId("eskara-2026");

    // Assert
    expect(find.mock.calls).toEqual([
      [
        { layerSetId: "eskara-2026", detail: { $ne: null } },
        {
          projection: { _id: 1, category: 1, location: 1, title: 1, hours: 1, fields: 1, actions: 1, detail: 1 },
          maxTimeMS: HOT_READ_MAX_TIME_MS,
        },
      ],
    ]);
  });

  it("gives no sheet to a place the overlay route would not serve, and says so", async () => {
    // Arrange
    toArray.mockResolvedValue([{ ...PLACE, title: { ko: "" }, detail: { kind: "booth", blocks: [], actions: [] } }]);

    // Act
    const places = await listPlacesWithDetailByLayerSetId("eskara-2026");

    // Assert
    expect(places).toEqual([]);
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(logText(mockLogger.warn.mock.calls[0])).toMatch(/not renderable/);
  });
});
