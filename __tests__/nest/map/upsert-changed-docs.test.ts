import fs from "fs";
import path from "path";
import { BSON } from "mongodb";
import { fixtureMiniAppIds } from "../../helpers/miniapps/registry-fixture";
import { srcLoader } from "../../helpers/src-loader";

const { upsertChangedDocs } = require("../../../scripts/lib/upsert-changed-docs");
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
  load: srcLoader,
});
const truck = docs.find((d: { detail: unknown }) => d.detail !== null);

describe("upsertChangedDocs", () => {
  it("writes nothing when the sheet re-imports unchanged", async () => {
    const { collection, bulkWrite } = collectionOf(docs.map(asStored));

    const result = await upsertChangedDocs(collection, docs, new Date());

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: docs.length });
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it("writes a place whose ONLY change is its detail", async () => {
    const edited = {
      ...truck,
      detail: { ...truck.detail, blocks: truck.detail.blocks.slice(0, 1) },
    };
    const { collection, bulkWrite } = collectionOf([asStored(truck)]);

    await upsertChangedDocs(collection, [edited], new Date());

    expect(bulkWrite).toHaveBeenCalledTimes(1);
    const [ops] = bulkWrite.mock.calls[0]!;
    expect(ops).toHaveLength(1);
    expect(ops[0].updateOne.filter).toEqual({ _id: truck._id });
    expect(ops[0].updateOne.update.$set.detail).toEqual(edited.detail);
  });

  it("writes a place stored before `detail` existed, once", async () => {
    const plain = docs.find((d: { detail: unknown }) => d.detail === null);
    const before = { ...plain };
    delete before.detail;
    const { collection, bulkWrite } = collectionOf([asStored(before)]);

    await upsertChangedDocs(collection, [plain], new Date());

    expect(bulkWrite).toHaveBeenCalledTimes(1);
  });

  it("writes a document whose only change is a field no list of compared fields names", async () => {
    const stored = { _id: "a", title: "same", note: "before" };
    const { collection, bulkWrite } = collectionOf([stored]);

    await upsertChangedDocs(collection, [{ ...stored, note: "after" }], new Date());

    expect(bulkWrite).toHaveBeenCalledTimes(1);
    expect(bulkWrite.mock.calls[0]![0][0].updateOne.update.$set).toMatchObject({ note: "after" });
  });

  it("ignores updatedAt, which every parse stamps afresh", async () => {
    const stored = { _id: "a", title: "same", updatedAt: new Date("2026-12-01T00:00:00Z") };
    const { collection, bulkWrite } = collectionOf([stored]);

    const result = await upsertChangedDocs(collection, [{ ...stored, updatedAt: new Date("2026-12-20T00:00:00Z") }], new Date());

    expect(result).toEqual({ inserted: 0, updated: 0, unchanged: 1 });
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it("writes a document that is not stored yet", async () => {
    const { collection, bulkWrite } = collectionOf([]);

    await upsertChangedDocs(collection, [{ _id: "new", title: "t" }], new Date());

    expect(bulkWrite).toHaveBeenCalledTimes(1);
  });
});
