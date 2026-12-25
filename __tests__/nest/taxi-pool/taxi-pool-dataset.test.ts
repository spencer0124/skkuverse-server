import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { TaxiPoolRepository } from "../../../src/taxi-pool/taxi-pool.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../helpers/cli/stored-dataset");
const { CATALOG } = require("../../../cli/datasets/catalog");
const { checkContent } = require("../../../cli/datasets/checks");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/taxi-pool/taxi-pool.repository");
type Fixture = typeof import("../../helpers/taxi-pool/places-fixture");

const NOW = new Date("2026-12-22T03:00:00.000Z");
const AUTHOR = "alice@example.com";

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: TaxiPoolRepository;
let fixture: Fixture;

function refusals(dataset: string, data: unknown, stored: Record<string, unknown> = {}): string[] {
  const { issues } = checkContent(CATALOG, dataset, data, stored) as { issues: Array<{ dataset: string; path: Array<string | number>; message: string }> };
  return issues.map(({ dataset: at, path: where, message }) => `${at} ${where.join(".")}: ${message}`);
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
  await clearCollections(content);
});

describe("a taxi-pool-places dataset as stored, read by TaxiPoolRepository", () => {
  it("reads back the pushed places, parsed as the server parses them, at their revision", async () => {
    await store.create(content, "taxi-pool-places", { places: [] }, { by: AUTHOR, now: NOW });
    const result = await store.push(content, "taxi-pool-places", fixture.placesDataset(), { baseRevision: 1, by: AUTHOR, now: NOW });

    const stored = await repository.findPlaces();

    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, data: fixture.placesDataset() });
  });

  it("passes its checks", () => {
    expect(refusals("taxi-pool-places", fixture.placesDataset())).toEqual([]);
  });

  it.each<[string, (places: Array<Record<string, unknown>>) => void, RegExp]>([
    ["the id other", (places) => (places[3]!.id = "other"), /^taxi-pool-places places\.3\.id: /],
    ["an id listed twice, naming the second place", (places) => (places[3]!.id = "nsc"), /^taxi-pool-places places\.3\.id: duplicate place id "nsc"$/],
    ["a place that still carries a group", (places) => (places[0]!.group = "hssc"), /^taxi-pool-places places\.0: /],
  ])("is refused with %s", (_what, change, refusal) => {
    const listed = fixture.placesDataset();
    change(listed.places as Array<Record<string, unknown>>);

    expect(refusals("taxi-pool-places", listed)).toEqual([expect.stringMatching(refusal)]);
  });
});
