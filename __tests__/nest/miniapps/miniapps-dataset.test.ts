import fs from "node:fs";
import path from "node:path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { MiniappsRepository } from "../../../src/miniapps/miniapps.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../helpers/cli/stored-dataset");
const { CATALOG } = require("../../../cli/datasets/catalog");
const { checkContent } = require("../../../cli/datasets/checks");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/miniapps/miniapps.repository");
type RegistryFixture = typeof import("../../helpers/miniapps/registry-fixture");
type SchemaModule = typeof import("../../../src/miniapps/miniapps.schema");
type Layout = { sections: Array<{ type: string; tiles?: Array<Record<string, unknown>> }> };

const NOW = new Date("2026-10-20T03:00:00.000Z");
const AUTHOR = "alice@example.com";

function fixtureLayout(): Layout {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "../ui/fixtures/home-layout.dataset.json"), "utf8")) as Layout & { _about?: string };
  delete layout._about;
  return layout;
}

function layoutWithTile(id: string): { layout: Layout; tilePath: string } {
  const layout = fixtureLayout();
  const grid = layout.sections.findIndex((section) => section.type === "tile_grid");
  const tiles = layout.sections[grid]!.tiles!.filter((tile) => tile.id !== id);
  tiles.push({ kind: "miniapp", id });
  layout.sections[grid]!.tiles = tiles;
  return { layout, tilePath: `sections.${grid}.tiles.${tiles.length - 1}.id` };
}

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: MiniappsRepository;
let registries: RegistryFixture;
let schema: SchemaModule;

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
  registries = require("../../helpers/miniapps/registry-fixture") as RegistryFixture;
  schema = require("../../../src/miniapps/miniapps.schema") as SchemaModule;
  const { MiniappsRepository: Repository } = require("../../../src/miniapps/miniapps.repository") as RepositoryModule;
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

describe("a mini app registry as stored, read by MiniappsRepository", () => {
  it("reads back the pushed registry, parsed as the server parses it, at its revision", async () => {
    const pushed = registries.fixtureRegistryWithWaveRun();
    await store.create(content, "miniapps", registries.fixtureRegistry(), { by: AUTHOR, now: NOW });
    const result = await store.push(content, "miniapps", pushed, { baseRevision: 1, by: AUTHOR, now: NOW });

    const stored = await repository.findRegistry();

    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, registry: schema.checkedRegistry.parse(pushed) });
  });

  it("passes its checks", () => {
    expect(refusals("miniapps", registries.fixtureRegistry())).toEqual([]);
  });
});

describe("a mini app the stored home layout names", () => {
  it("cannot be dropped from the registry, which names home-layout, the tile's path and the id", () => {
    const { layout, tilePath } = layoutWithTile("mukja");
    const registry = registries.fixtureRegistry();
    registry.index.miniApps = registry.index.miniApps.filter((entry) => entry.id !== "mukja");
    delete registry.details.mukja;

    expect(refusals("miniapps", registry, { miniapps: registries.fixtureRegistry(), "home-layout": layout })).toContain(`home-layout ${tilePath}: "mukja" is no longer in miniapps`);
  });
});

describe("a home layout checked against two registries that differ", () => {
  it("is accepted where the registry holds its tile and refused where it does not, naming the tile's path and the id", () => {
    const { layout, tilePath } = layoutWithTile("wave-run");

    expect(refusals("home-layout", layout, { miniapps: registries.fixtureRegistryWithWaveRun() })).toEqual([]);
    expect(refusals("home-layout", layout, { miniapps: registries.fixtureRegistry() })).toEqual([`home-layout ${tilePath}: "wave-run" is not a registered mini app`]);
  });
});
