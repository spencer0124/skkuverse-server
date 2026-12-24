import { type Collection, type Db, MongoClient } from "mongodb";
import { storeParts, toManifest, toStoredPart } from "../../cli/datasets/parts";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startMongod, type TestMongod } from "../helpers/mongod";

const SAVED = { by: "alice@example.com", now: new Date("2026-10-19T03:00:00.000Z") };
const partOf = (line: string, trains: string[]) => toStoredPart("tables", { key: `${line}-weekday`, data: { line, trains }, summary: { trainCount: trains.length } });

let mongod: TestMongod;
let client: MongoClient;
let db: Db;
let stored: Collection<{ _id: string }>;

beforeAll(async () => {
  mongod = await startMongod();
  client = await MongoClient.connect(mongod.uri);
  db = client.db("content");
  stored = db.collection("dataset_parts");
}, MONGOD_START_TIMEOUT_MS);

afterAll(async () => {
  await client?.close();
  await mongod?.stop();
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  await db.dropDatabase();
});

describe("a part of a dataset", () => {
  it("is named by its content, whatever the order of its keys", () => {
    const { partId } = partOf("1", ["05:30"]);

    expect(partId).toMatch(/^tables\/1-weekday@[0-9a-f]{16}$/);
    expect(toStoredPart("tables", { key: "1-weekday", data: { trains: ["05:30"], line: "1" } }).partId).toBe(partId);
    expect(partOf("1", ["05:31"]).partId).not.toBe(partId);
  });

  it("is listed in the manifest by key, with its summary", () => {
    const [first, second] = [partOf("1", ["05:30", "05:40"]), partOf("2", ["05:31"])];

    expect(toManifest([second, first])).toEqual({
      parts: [
        { key: "1-weekday", partId: first.partId, summary: { trainCount: 2 } },
        { key: "2-weekday", partId: second.partId, summary: { trainCount: 1 } },
      ],
    });
  });

  it("is stored once, however often it is written", async () => {
    await storeParts(db, "tables", [partOf("1", ["05:30"])], SAVED);

    const again = await storeParts(db, "tables", [partOf("1", ["05:30"]), partOf("2", ["05:31"])], SAVED);

    expect(again).toEqual({ ok: true });
    expect((await stored.find().toArray()).map(({ _id }) => _id).sort()).toEqual([partOf("1", ["05:30"]).partId, partOf("2", ["05:31"]).partId]);
  });

  it("never overwrites a stored part of the same id and other content", async () => {
    const { partId } = partOf("1", ["05:30"]);
    const impostor = { _id: partId, dataset: "tables", key: "1-weekday", sha256: "f".repeat(64), data: { other: true } };
    await stored.insertOne(impostor);

    const refused = await storeParts(db, "tables", [partOf("1", ["05:30"])], SAVED);

    expect(refused).toEqual({ ok: false, reason: "collision", partId });
    expect(await stored.findOne({ _id: partId })).toEqual(impostor);
  });
});
