// docs/decisions/0013-runtime-data-in-mongodb.md (D3, D6)

import fs from "fs";
import path from "path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { UiTransitRepository } from "../../../src/ui/transit/ui-transit.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../../scripts/lib/datasets/store");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/ui/transit/ui-transit.repository");

const NOW = new Date("2026-10-19T03:00:00.000Z");
const AUTHOR = "alice@example.com";

function fixtureLayout(): Record<string, unknown> {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/transit-layout.dataset.json"), "utf8")) as Record<string, unknown>;
  delete layout._about;
  return layout;
}

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: UiTransitRepository;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  const { UiTransitRepository: Repository } = require("../../../src/ui/transit/ui-transit.repository") as RepositoryModule;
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

describe("a transit layout stored by npm run data, read by UiTransitRepository", () => {
  it("reads back the pushed layout, equal to the data pushed, at its revision", async () => {
    // Arrange
    const first = fixtureLayout();
    const pushed = fixtureLayout() as { sections: Array<Record<string, unknown>> };
    pushed.sections = [pushed.sections[1]!, pushed.sections[0]!, pushed.sections[2]!];
    await store.create(content, "transit-layout", first, { by: AUTHOR, now: NOW });
    const result = await store.push(content, "transit-layout", pushed, { baseRevision: 1, by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findTransitLayout();

    // Assert
    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, layout: pushed });
  });

  it("reads a stored layout that holds a field the schema refuses as null", async () => {
    // Arrange
    await store.create(content, "transit-layout", { ...fixtureLayout(), sectionz: [] }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findTransitLayout();

    // Assert
    expect(stored).toBeNull();
  });

  it("reads a database that holds no transit-layout dataset as null", async () => {
    // Arrange
    await store.create(content, "home-layout", { version: 1, sections: [] }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findTransitLayout();

    // Assert
    expect(stored).toBeNull();
  });
});
