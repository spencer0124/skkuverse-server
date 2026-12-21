import fs from "fs";
import path from "path";
import type { Db as MongoDb } from "mongodb";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";
import { srcLoader } from "../../helpers/src-loader";

const store = require("../../../scripts/lib/datasets/store");
const { parseSheet } = require("../../../scripts/import-eventmap-places");
const { resolveDbName } = require("../../../scripts/lib/db-name");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RegistryFixture = typeof import("../../helpers/miniapps/registry-fixture");

const NOW = new Date("2026-10-20T03:00:00.000Z");
const AUTHOR = "alice@example.com";
const LAYER_SET_ID = "eskara-2026";
const REAL_FILE = path.join(__dirname, "../../../scripts/data/eskara-2026-places.json");

function sheetNaming(actionValue: string): string {
  return JSON.stringify({
    layerSetId: LAYER_SET_ID,
    campus: "nsc",
    places: [
      {
        id: "bar-01",
        category: "bar",
        lat: 37.294749,
        lng: 126.97076,
        title: "슈퍼 정통 X 경영 브라더스",
        hours: [],
        order: 70,
        actions: [{ id: "m", label: "가기", actionType: "miniapp", actionValue }],
      },
    ],
  });
}

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let registries: RegistryFixture;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  registries = require("../../helpers/miniapps/registry-fixture") as RegistryFixture;
}, MONGOD_START_TIMEOUT_MS);

afterAll(async () => {
  try {
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  await content.dropDatabase();
});

describe("parseSheet", () => {
  it("refuses a place naming an id the stored registry lacks, at its action", async () => {
    await store.create(content, "miniapps", registries.fixtureRegistry(), { by: AUTHOR, now: NOW });

    const { docs, errors } = await parseSheet(sheetNaming("wave-run/x"), { layerSetId: LAYER_SET_ID, contentDb: content, load: srcLoader });

    expect(docs).toEqual([]);
    expect(errors).toEqual(['places[0] ("bar-01").actions[0].actionValue names an unregistered mini app "wave-run"']);
  });

  it("accepts the same place once the stored registry holds the id", async () => {
    await store.create(content, "miniapps", registries.fixtureRegistryWithWaveRun(), { by: AUTHOR, now: NOW });

    const { docs, errors } = await parseSheet(sheetNaming("wave-run/x"), { layerSetId: LAYER_SET_ID, contentDb: content, load: srcLoader });

    expect(errors).toEqual([]);
    expect(docs.map((doc: { _id: string }) => doc._id)).toEqual(["eskara-2026-bar-01"]);
  });

  it("refuses the committed sheet against a registry without eskara-2026, at each of its actions", async () => {
    const registry = registries.fixtureRegistry();
    registry.index.miniApps = registry.index.miniApps.filter((entry) => entry.id !== "eskara-2026");
    delete registry.details["eskara-2026"];
    await store.create(content, "miniapps", registry, { by: AUTHOR, now: NOW });

    const { errors } = await parseSheet(fs.readFileSync(REAL_FILE, "utf8"), { layerSetId: LAYER_SET_ID, contentDb: content, load: srcLoader });

    expect(errors.length).toBeGreaterThan(0);
    for (const error of errors) expect(error).toMatch(/\.actionValue names an unregistered mini app "eskara-2026"$/);
  });

  it("refuses to parse when the target database holds no registry, naming the database", async () => {
    await expect(parseSheet(sheetNaming("eskara-2026"), { layerSetId: LAYER_SET_ID, contentDb: content, load: srcLoader })).rejects.toThrow(content.databaseName);
  });
});

describe("resolveDbName", () => {
  it.each([
    ["production", "skku_content"],
    ["test", "skku_content_test"],
    ["development", "skku_content_dev"],
  ])("under NODE_ENV=%s targets %s, as the importer's eventmap database does", (nodeEnv, expected) => {
    const saved = { nodeEnv: process.env.NODE_ENV, base: process.env.MONGO_CONTENT_DB_NAME };
    try {
      process.env.NODE_ENV = nodeEnv;
      process.env.MONGO_CONTENT_DB_NAME = "skku_content";

      const dbName = resolveDbName("MONGO_CONTENT_DB_NAME", process.env.NODE_ENV);

      expect(dbName).toBe(expected);
    } finally {
      restoreEnv("NODE_ENV", saved.nodeEnv);
      restoreEnv("MONGO_CONTENT_DB_NAME", saved.base);
    }
  });

  it("refuses to pick a database when MONGO_CONTENT_DB_NAME is unset", () => {
    const saved = process.env.MONGO_CONTENT_DB_NAME;
    try {
      delete process.env.MONGO_CONTENT_DB_NAME;

      expect(() => resolveDbName("MONGO_CONTENT_DB_NAME", process.env.NODE_ENV)).toThrow(/MONGO_CONTENT_DB_NAME/);
    } finally {
      restoreEnv("MONGO_CONTENT_DB_NAME", saved);
    }
  });
});
