import fs from "node:fs";
import path from "node:path";
import type { Db as MongoDb } from "mongodb";
import { Test } from "@nestjs/testing";
import type { GamesRepository } from "../../../src/games/games.repository";
import { MONGOD_START_TIMEOUT_MS, assertConfigReaches, clearCollections, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";

const store = require("../../helpers/cli/stored-dataset");
const { CATALOG } = require("../../../cli/datasets/catalog");
const { checkContent } = require("../../../cli/datasets/checks");

type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RepositoryModule = typeof import("../../../src/games/games.repository");
type GamesFixture = typeof import("../../helpers/games/games-fixture");
type RegistryFixture = typeof import("../../helpers/miniapps/registry-fixture");
type Layout = { sections: Array<{ type: string; tiles?: Array<Record<string, unknown>> }> };

const NOW = new Date("2026-10-21T03:00:00.000Z");
const AUTHOR = "alice@example.com";

let mongod: TestMongod;
let db: Db;
let content: MongoDb;
let repository: GamesRepository;
let fixtures: GamesFixture;
let registries: RegistryFixture;

function refusals(dataset: string, data: unknown, stored: Record<string, unknown> = {}): string[] {
  const { issues } = checkContent(CATALOG, dataset, data, stored) as { issues: Array<{ dataset: string; path: Array<string | number>; message: string }> };
  return issues.map(({ dataset: at, path: where, message }) => `${at} ${where.join(".")}: ${message}`);
}

function layoutWithGameTile(id: string): { layout: Layout; tilePath: string } {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "../ui/fixtures/home-layout.dataset.json"), "utf8")) as Layout & { _about?: string };
  delete layout._about;
  const grid = layout.sections.findIndex((section) => section.type === "tile_grid");
  const tiles = layout.sections[grid]!.tiles!.filter((tile) => tile.id !== id);
  tiles.push({ kind: "game", id });
  layout.sections[grid]!.tiles = tiles;
  return { layout, tilePath: `sections.${grid}.tiles.${tiles.length - 1}.id` };
}

function registryWith(id: string): ReturnType<RegistryFixture["fixtureRegistry"]> {
  const registry = registries.fixtureRegistry();
  registry.index.miniApps.push({ id, name: id, order: 60, homeLogo: { kind: "emoji", emoji: "🎮" } });
  registry.details[id] = { version: 1, id, startUrl: `https://${id}.example.com/`, verified: false, relatedLinks: [] };
  return registry;
}

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  content = db.getClient().db(config.content.dbName);
  fixtures = require("../../helpers/games/games-fixture") as GamesFixture;
  registries = require("../../helpers/miniapps/registry-fixture") as RegistryFixture;
  const { GamesRepository: Repository } = require("../../../src/games/games.repository") as RepositoryModule;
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

describe("a games dataset as stored, read by GamesRepository", () => {
  it("reads back the pushed games, parsed as the server parses them, at their revision", async () => {
    await store.create(content, "games", fixtures.emptyGames(), { by: AUTHOR, now: NOW });
    const result = await store.push(content, "games", fixtures.listedGames(), { baseRevision: 1, by: AUTHOR, now: NOW });

    const stored = await repository.findGames();

    expect(result).toMatchObject({ ok: true, revision: 2 });
    expect(stored).toEqual({ revision: 2, data: fixtures.listedGames() });
  });

  it("passes its checks when it is empty", () => {
    expect(refusals("games", fixtures.emptyGames())).toEqual([]);
  });

  it("is refused where its schema refuses it, naming the path", () => {
    const listed = fixtures.listedGames();
    listed.games[0]!.minHostProtocol = 0;

    expect(refusals("games", listed)).toEqual([expect.stringMatching(/^games games\.0\.minHostProtocol: /)]);
  });
});

describe("one id namespace across the games and the mini-app registry", () => {
  it("refuses a game whose id the stored mini-app registry holds, naming the id", () => {
    expect(refusals("games", fixtures.listedGames(), { miniapps: registryWith("apple-game") })).toContain('games games.0.id: "apple-game" is already an id in miniapps');
  });

  it("refuses a game named timetable while the mini-app registry has timetable, naming the id", () => {
    const listed = fixtures.listedGames();
    listed.games.push({ id: "timetable", entryUrl: "https://timetable.game.skkuverse.com/", enabled: true, minHostProtocol: 1 });

    expect(refusals("games", listed, { miniapps: registries.fixtureRegistry() })).toContain('games games.2.id: "timetable" is already an id in miniapps');
  });

  it("refuses a mini app whose id the stored games list, naming the id", () => {
    const position = registries.fixtureRegistry().index.miniApps.length;

    expect(refusals("miniapps", registryWith("suika-game"), { games: fixtures.listedGames() })).toContain(`miniapps index.miniApps.${position}.id: "suika-game" is already an id in games`);
  });

  it("accepts games whose ids no stored mini app holds", () => {
    expect(refusals("games", fixtures.listedGames(), { miniapps: registries.fixtureRegistry() })).toEqual([]);
  });
});

describe("a game whose entry URL is off its origin", () => {
  it.each([
    ["another game's origin", "https://suika-game.game.skkuverse.com/"],
    ["a mini app's origin", "https://mukja.mini.skkuverse.com/"],
  ])("is refused on %s, naming the entry URL's path", (_case, entryUrl) => {
    const listed = fixtures.listedGames();
    listed.games[0]!.entryUrl = entryUrl;

    expect(refusals("games", listed)).toContain('games games.0.entryUrl: "apple-game" owns https://apple-game.game.skkuverse.com, so its entryUrl must be on it');
  });

  it("is refused for an id no first-party game origin maps to, naming the id", () => {
    const games = [{ id: "new-game", entryUrl: "https://new-game.game.skkuverse.com/", enabled: true, minHostProtocol: 1 }];

    expect(refusals("games", { games })).toContain('games games.0.id: "new-game" has no first-party game origin in src/infra/origins.ts');
  });
});

describe("home layout game tiles against the stored games", () => {
  const NEW_GAME = { id: "new-game", entryUrl: "https://new-game.game.skkuverse.com/", enabled: true, minHostProtocol: 1 };
  const listedWithNewGame = () => {
    const listed = fixtures.listedGames();
    listed.games.push(NEW_GAME);
    return listed;
  };

  it("refuses a tile for a game neither listed nor bundled, naming the tile's path and the id", () => {
    const { layout, tilePath } = layoutWithGameTile("new-game");

    expect(refusals("home-layout", layout, { miniapps: registries.fixtureRegistry(), games: fixtures.listedGames() })).toContain(`home-layout ${tilePath}: "new-game" is not in games`);
  });

  it("refuses a tile for an unbundled game while no games dataset is stored", () => {
    const { layout, tilePath } = layoutWithGameTile("new-game");

    expect(refusals("home-layout", layout, { miniapps: registries.fixtureRegistry() })).toContain(`home-layout ${tilePath}: "new-game" is not in games (no stored dataset)`);
  });

  it.each(["wave-run", "subway-typing", "apple-game", "suika-game"])("accepts a tile for %s, bundled, while no games dataset is stored", (id) => {
    expect(refusals("home-layout", layoutWithGameTile(id).layout, { miniapps: registries.fixtureRegistry() })).toEqual([]);
  });

  it("accepts a tile for a game the stored games list", () => {
    expect(refusals("home-layout", layoutWithGameTile("new-game").layout, { miniapps: registries.fixtureRegistry(), games: listedWithNewGame() })).toEqual([]);
  });

  it("refuses to drop a listed game a stored layout names, naming home-layout", () => {
    const { layout, tilePath } = layoutWithGameTile("new-game");
    const stored = { miniapps: registries.fixtureRegistry(), games: listedWithNewGame(), "home-layout": layout };

    expect(refusals("games", fixtures.listedGames(), stored)).toContain(`home-layout ${tilePath}: "new-game" is no longer in games`);
  });
});
