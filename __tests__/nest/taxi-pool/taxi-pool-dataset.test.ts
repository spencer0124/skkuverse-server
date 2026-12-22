import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { TaxiPoolRepository } from "../../../src/taxi-pool/taxi-pool.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../../scripts/lib/datasets/store");
const { run } = require("../../../scripts/data");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/taxi-pool/taxi-pool.repository");
type Fixture = typeof import("../../helpers/taxi-pool/places-fixture");

const NOW = new Date("2026-12-22T03:00:00.000Z");
const AUTHOR = "alice@example.com";
const BASE = "skku_content";
const DEV = "skku_content_dev";
const REPO = path.join(__dirname, "../../..");
const srcLoader = (relativePath: string): unknown => require(path.join(REPO, "src", relativePath));

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: TaxiPoolRepository;
let fixture: Fixture;
let root: string;

async function data(argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, {
    env: { MONGO_URL: mongod.uri, MONGO_CONTENT_DB_NAME: BASE },
    root,
    load: srcLoader,
    stdout: { write: (text: string) => out.push(text) },
    stderr: { write: (text: string) => err.push(text) },
    isTTY: false,
    ask: async () => "",
    now: () => NOW,
    whoami: () => AUTHOR,
    serverSelectionTimeoutMS: 1_000,
  });
  return { code, out: out.join(""), err: err.join("") };
}

function jsonFile(name: string, body: unknown): string {
  const file = path.join(root, name);
  fs.writeFileSync(file, JSON.stringify(body));
  return file;
}

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  fixture = require("../../helpers/taxi-pool/places-fixture") as Fixture;
  const { TaxiPoolRepository: Repository } = require("../../../src/taxi-pool/taxi-pool.repository") as RepositoryModule;
  const testingModule = await Test.createTestingModule({ providers: [Repository] }).compile();
  repository = testingModule.get(Repository);
}, MONGOD_START_TIMEOUT_MS);

afterAll(async () => {
  try {
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "taxi-pool-dataset-"));
  await clearCollections(content);
  await db.getClient().db(DEV).dropDatabase();
  await db.getClient().db(BASE).dropDatabase();
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("a taxi-pool-places dataset stored by npm run data, read by TaxiPoolRepository", () => {
  it("reads back the pushed places, parsed as the server parses them, at their revision", async () => {
    await store.create(content, "taxi-pool-places", { places: [] }, { by: AUTHOR, now: NOW });
    const result = await store.push(content, "taxi-pool-places", fixture.placesDataset(), { baseRevision: 1, by: AUTHOR, now: NOW });

    const stored = await repository.findPlaces();

    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, data: fixture.placesDataset() });
  });

  it("creates revision 1 from the seeded list through the tool, which its checks accept", async () => {
    const file = jsonFile("taxi-pool-places.json", fixture.placesDataset());

    const result = await data(["push", "taxi-pool-places", "--create", "--file", file, "--note", "seed"]);

    expect(result.code).toBe(0);
    expect(await store.readDataset(db.getClient().db(DEV), "taxi-pool-places")).toMatchObject({ revision: 1, data: fixture.placesDataset() });
  });

  it("writes nothing on a dry run, which prints what a push would store", async () => {
    const file = jsonFile("taxi-pool-places.json", fixture.placesDataset());

    const result = await data(["push", "taxi-pool-places", "--create", "--file", file, "--dry-run"]);

    expect(result.code).toBe(0);
    expect(await store.readDataset(db.getClient().db(DEV), "taxi-pool-places")).toBeNull();
  });

  it("refuses through the tool the id other, naming the path, and writes nothing", async () => {
    const listed = fixture.placesDataset();
    listed.places[3]!.id = "other";
    const file = jsonFile("taxi-pool-places.json", listed);

    const result = await data(["push", "taxi-pool-places", "--create", "--file", file]);

    expect(result.code).toBe(1);
    expect(result.err).toContain("taxi-pool-places  places.3.id");
    expect(await store.readDataset(db.getClient().db(DEV), "taxi-pool-places")).toBeNull();
  });

  it("refuses through the tool an id listed twice, naming the second place, and writes nothing", async () => {
    const listed = fixture.placesDataset();
    listed.places[3]!.id = "nsc";
    const file = jsonFile("taxi-pool-places.json", listed);

    const result = await data(["push", "taxi-pool-places", "--create", "--file", file]);

    expect(result.code).toBe(1);
    expect(result.err).toContain('taxi-pool-places  places.3.id  duplicate place id "nsc"');
    expect(await store.readDataset(db.getClient().db(DEV), "taxi-pool-places")).toBeNull();
  });

  it("refuses through the tool a place that still carries a group, and writes nothing", async () => {
    const listed = fixture.placesDataset();
    listed.places[0]!.group = "hssc";
    const file = jsonFile("taxi-pool-places.json", listed);

    const result = await data(["push", "taxi-pool-places", "--create", "--file", file]);

    expect(result.code).toBe(1);
    expect(result.err).toContain("taxi-pool-places  places.0");
    expect(await store.readDataset(db.getClient().db(DEV), "taxi-pool-places")).toBeNull();
  });
});
