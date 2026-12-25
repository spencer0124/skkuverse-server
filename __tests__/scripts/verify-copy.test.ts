import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoClient } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startMongod, type TestMongod } from "../helpers/mongod";

const { copyData, describeNamespace, namespacesOf } = require("../../scripts/verify/copy");
const { startMongod: startCopyMongod } = require("../../scripts/verify/processes");

const ENV = {
  MONGO_DB_NAME_BUS_CAMPUS: "campus",
  MONGO_BUILDING_DB_NAME: "building",
  MONGO_NOTICES_DB_NAME: "notices",
  MONGO_EVENTMAP_DB_NAME: "eventmap",
  MONGO_CONTENT_DB_NAME: "content",
};

let source: TestMongod;
let work: string;
let meta: { copiedAt: string; dbNames: Record<string, string>; counts: Record<string, number> };
let copy: { client: MongoClient; stop(): Promise<void> };

const run = () => ({ dir: work, record: () => undefined });

beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), "verify-copy-"));
  source = await startMongod();
  const client = await MongoClient.connect(source.uri);
  await client.db("campus").collection("bus_cache").insertOne({ _id: "k" as never, _updatedAt: new Date("2026-12-25T05:00:00Z") });
  await client.db("campus").collection("bus_cache").createIndex({ _updatedAt: 1 }, { expireAfterSeconds: 60 });
  await client.db("campus").collection("unlisted").insertOne({ a: 1 });
  await client.db("notices").collection("notices").insertOne({ author: "A Person", title: "t", noticeDate: "2026-12-01" });
  await client.db("notices").collection("notices").createIndex({ sourceId: 1, date: -1 });
  await client.db("content").collection("datasets").insertOne({ _id: "games" as never, updatedBy: "someone@example.org", data: {} });
  await client.db("food").collection("meals").insertOne({ _id: "m" as never });
  await client.db("food_dev").collection("meals").insertOne({ _id: "dev" as never });
  await client.db("apps").collection("miniapp_manifests").insertOne({ _id: "o" as never });
  await client.close();

  await copyData({ sourceUrl: source.uri, env: ENV, dir: work, run: run() });
  meta = JSON.parse(fs.readFileSync(path.join(work, "copy.json"), "utf8"));
  copy = await startCopyMongod({ dbPath: path.join(work, "db"), run: run() });
}, MONGOD_START_TIMEOUT_MS * 2);

afterAll(async () => {
  await copy?.stop();
  await source?.stop();
  fs.rmSync(work, { recursive: true, force: true });
}, MONGOD_STOP_TIMEOUT_MS);

const collection = (db: string, name: string) => copy.client.db(db).collection(name);

describe("copying the data", () => {
  it("puts each database under the name a development server reads", async () => {
    await expect(collection("campus_dev", "bus_cache").countDocuments()).resolves.toBe(1);
    await expect(collection("food_dev", "meals").distinct("_id")).resolves.toEqual(["m"]);
  });

  it("finds a database the environment does not name by its collections, never a _dev one", () => {
    expect(meta.dbNames).toMatchObject({ MONGO_MEALS_DB_NAME: "food", MONGO_MINIAPPS_DB_NAME: "apps" });
  });

  it("leaves out who wrote a document", async () => {
    await expect(collection("notices_dev", "notices").findOne({}, { projection: { _id: 0, author: 1, title: 1 } })).resolves.toEqual({
      author: "redacted",
      title: "t",
    });
    await expect(collection("content_dev", "datasets").findOne({}, { projection: { updatedBy: 1 } })).resolves.toMatchObject({ updatedBy: "redacted" });
  });

  it("copies the indexes a query may hint and no TTL index, which would delete the copy's documents", async () => {
    const hinted = await collection("notices_dev", "notices").indexes();
    const cached = await collection("campus_dev", "bus_cache").indexes();

    expect(hinted.map((index) => index.key)).toContainEqual({ sourceId: 1, date: -1 });
    expect(cached.map((index) => index.name)).toEqual(["_id_"]);
  });

  it("copies only the listed collections, and names them as what a server may read", async () => {
    await expect(copy.client.db("campus_dev").listCollections({ name: "unlisted" }).toArray()).resolves.toEqual([]);
    expect(namespacesOf(meta).has("campus_dev.bus_cache")).toBe(true);
    expect(namespacesOf(meta).has("campus_dev.unlisted")).toBe(false);
  });

  it("names a namespace by its collection and the variable of its database", () => {
    expect(describeNamespace("campus_dev.unlisted", meta.dbNames)).toBe("the collection unlisted of MONGO_DB_NAME_BUS_CAMPUS");
  });

  it("does not let a server read a listed collection the copy was made without", () => {
    const without = Object.fromEntries(Object.entries(meta.counts).filter(([name]) => name !== "bus_cache"));

    expect(namespacesOf({ ...meta, counts: without }).has("campus_dev.bus_cache")).toBe(false);
  });
});
