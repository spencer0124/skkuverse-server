// docs/decisions/0013-runtime-data-in-mongodb.md (D3, D6)

import fs from "fs";
import path from "path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { UiCampusRepository } from "../../../src/ui/campus/ui-campus.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../../scripts/lib/datasets/store");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/ui/campus/ui-campus.repository");

const NOW = new Date("2026-10-19T03:00:00.000Z");
const AUTHOR = "alice@example.com";

function fixtureBanners(): Record<string, unknown> {
  const banners = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/campus-banners.dataset.json"), "utf8")) as Record<string, unknown>;
  delete banners._about;
  return banners;
}

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: UiCampusRepository;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  const { UiCampusRepository: Repository } = require("../../../src/ui/campus/ui-campus.repository") as RepositoryModule;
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

describe("campus banners stored by npm run data, read by UiCampusRepository", () => {
  it("reads back the pushed banners, equal to the data pushed, at its revision", async () => {
    // Arrange
    const first = fixtureBanners();
    const pushed = fixtureBanners() as { items: Array<Record<string, unknown>> };
    pushed.items = pushed.items.slice(1);
    await store.create(content, "campus-banners", first, { by: AUTHOR, now: NOW });
    const result = await store.push(content, "campus-banners", pushed, { baseRevision: 1, by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findCampusBanners();

    // Assert
    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, banners: pushed });
  });

  it("reads stored banners that hold a field the schema refuses as null", async () => {
    // Arrange
    await store.create(content, "campus-banners", { ...fixtureBanners(), itemz: [] }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findCampusBanners();

    // Assert
    expect(stored).toBeNull();
  });

  it("reads a database that holds no campus-banners dataset as null", async () => {
    // Arrange
    await store.create(content, "home-layout", { version: 1, sections: [] }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findCampusBanners();

    // Assert
    expect(stored).toBeNull();
  });
});
