import fs from "fs";
import path from "path";
import { BSON } from "mongodb";
import { fixtureMiniAppIds } from "../../helpers/miniapps/registry-fixture";

const { upsertPlaces } = require("../../../scripts/lib/eventmap-db");
const { parsePlacesFile } = require("../../../scripts/lib/map-places-file");

const REAL_FILE = path.join(__dirname, "../../../scripts/data/eskara-2026-places.json");

function collectionOf(stored: unknown[]) {
  const bulkWrite = jest.fn().mockResolvedValue({ upsertedCount: 0, modifiedCount: 1 });
  const find = jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue(stored) });
  return { collection: { find, bulkWrite }, bulkWrite };
}

function asStored<T>(doc: T): T {
  return BSON.deserialize(BSON.serialize(doc as object)) as T;
}

const { docs } = parsePlacesFile(fs.readFileSync(REAL_FILE, "utf8"), {
  layerSetId: "eskara-2026",
  miniAppIds: fixtureMiniAppIds(),
});
const truck = docs.find((d: { detail: unknown }) => d.detail !== null);

describe("upsertPlaces", () => {
  it("writes nothing when the sheet re-imports unchanged", async () => {
    // Arrange
    const { collection, bulkWrite } = collectionOf(docs.map(asStored));

    // Act
    const result = await upsertPlaces(collection, docs, new Date());

    // Assert
    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: docs.length });
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it("writes a place whose ONLY change is its detail", async () => {
    // Arrange
    const edited = {
      ...truck,
      detail: { ...truck.detail, blocks: truck.detail.blocks.slice(0, 1) },
    };
    const { collection, bulkWrite } = collectionOf([asStored(truck)]);

    // Act
    await upsertPlaces(collection, [edited], new Date());

    // Assert
    expect(bulkWrite).toHaveBeenCalledTimes(1);
    const [ops] = bulkWrite.mock.calls[0]!;
    expect(ops).toHaveLength(1);
    expect(ops[0].updateOne.filter).toEqual({ _id: truck._id });
    expect(ops[0].updateOne.update.$set.detail).toEqual(edited.detail);
  });

  it("writes a place stored before `detail` existed, once", async () => {
    // Arrange
    const plain = docs.find((d: { detail: unknown }) => d.detail === null);
    const before = { ...plain };
    delete before.detail;
    const { collection, bulkWrite } = collectionOf([asStored(before)]);

    // Act
    await upsertPlaces(collection, [plain], new Date());

    // Assert
    expect(bulkWrite).toHaveBeenCalledTimes(1);
  });
});
