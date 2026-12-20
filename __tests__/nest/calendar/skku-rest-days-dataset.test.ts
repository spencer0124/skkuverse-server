// docs/decisions/0013-runtime-data-in-mongodb.md (D3, D6)

import fs from "fs";
import path from "path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { CalendarRepository } from "../../../src/calendar/calendar.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../../scripts/lib/datasets/store");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/calendar/calendar.repository");

const NOW = new Date("2026-10-20T03:00:00.000Z");
const AUTHOR = "alice@example.com";

function fixtureRestDays(): Record<string, string> {
  const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/skku-rest-days.dataset.json"), "utf8")) as Record<string, string>;
  delete dataset._about;
  return dataset;
}

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: CalendarRepository;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  const { CalendarRepository: Repository } = require("../../../src/calendar/calendar.repository") as RepositoryModule;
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

describe("rest days stored by npm run data, read by CalendarRepository", () => {
  it("reads back revision 1 as its two yearly rest days", async () => {
    // Arrange
    await store.create(content, "skku-rest-days", fixtureRestDays(), { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findRestDays();

    // Assert
    expect(stored).toEqual({ revision: 1, restDays: { exact: new Map(), annual: new Map([["09-25", "건학기념일"], ["09-28", "공자탄신일"]]) } });
  });

  it("reads a pushed one-off rest day at the pushed revision", async () => {
    // Arrange
    await store.create(content, "skku-rest-days", fixtureRestDays(), { by: AUTHOR, now: NOW });
    const result = await store.push(content, "skku-rest-days", { ...fixtureRestDays(), "2027-03-02": "학사휴교" }, { baseRevision: 1, by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findRestDays();

    // Assert
    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored?.revision).toBe(2);
    expect(stored?.restDays.exact).toEqual(new Map([["2027-03-02", "학사휴교"]]));
  });

  it("reads a stored document the schema refuses as null", async () => {
    // Arrange
    await store.create(content, "skku-rest-days", { ...fixtureRestDays(), "02-30": "휴일" }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findRestDays();

    // Assert
    expect(stored).toBeNull();
  });

  it("reads a database that holds no skku-rest-days dataset as null", async () => {
    // Arrange
    await store.create(content, "bus-service-notices", { services: {} }, { by: AUTHOR, now: NOW });

    // Act
    const stored = await repository.findRestDays();

    // Assert
    expect(stored).toBeNull();
  });
});
