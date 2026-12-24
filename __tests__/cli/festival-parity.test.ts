import fs from "node:fs";
import path from "node:path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../src/infra/clock";
import { makeCheckout, type Checkout } from "../helpers/cli/checkout";
import { eskaraSheet, festivalDaysFromToday, movedTo } from "../helpers/cli/festival-world";
import { fixtureLayerSets } from "../helpers/map/layer-sets-fixture";
import { APP_BOOT_TIMEOUT_MS, assertConfigReaches, MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startReplicaSet, type TestMongod } from "../helpers/mongod";
import { appModulesUnder } from "../helpers/nest/app-modules";
import { srcLoader } from "../helpers/src-loader";

const store = require("../../cli/datasets/store");
const { parseSheet } = require("../../scripts/import-eventmap-places");
const { enableActivation, ensureActivation } = require("../../scripts/lib/eventmap-db");
const { upsertChangedDocs } = require("../../scripts/lib/upsert-changed-docs");

type BuildTestApp = typeof import("../helpers/nest/build-test-app")["buildTestApp"];
type Config = typeof import("../../src/infra/config");
type Db = typeof import("../../src/infra/db");
type RegistryFixture = typeof import("../helpers/miniapps/registry-fixture");
type Body = Record<string, any>;

const FESTIVAL = "eskara-2026";
const DAYS = festivalDaysFromToday(30);
const [DAY1, , DAY3] = DAYS;
const WINDOW = { enabled: true, from: `${DAY1}T00:00:00+09:00`, until: `${DAY3}T06:00:00+09:00` };
const FESTIVAL_NIGHT = new Date(`${DAY1}T21:00:00+09:00`);
const SAVED = { by: "parity@example.com", now: new Date("2026-09-30T00:00:00.000Z") };

const withoutExamples = <T>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll("example_club_", "club_")) as T;

let mongod: TestMongod;
let db: Db;
let config: Config;
let checkout: Checkout;

const eventmap = () => db.getClient().db(config.eventmap.dbName);
const content = () => db.getClient().db(config.content.dbName);

async function startOver(): Promise<void> {
  await Promise.all([eventmap().dropDatabase(), content().dropDatabase()]);
  const { fixtureRegistry } = require("../helpers/miniapps/registry-fixture") as RegistryFixture;
  await store.create(content(), "miniapps", fixtureRegistry(), SAVED);
}

async function storeWithTheScripts(): Promise<void> {
  const text = JSON.stringify(withoutExamples(movedTo(DAYS, JSON.parse(fs.readFileSync(path.join(__dirname, "../../scripts/data/eskara-2026-places.json"), "utf8")))));
  const { docs, errors } = await parseSheet(text, { layerSetId: FESTIVAL, contentDb: content(), load: srcLoader });
  expect(errors).toEqual([]);
  await store.create(content(), "map-layer-sets", movedTo(DAYS, fixtureLayerSets()), SAVED);
  await upsertChangedDocs(eventmap().collection("places"), docs, SAVED.now);
  await ensureActivation(eventmap().collection("activations"), FESTIVAL, SAVED.now);
  await enableActivation(eventmap().collection("activations"), FESTIVAL, SAVED.now, new Date(WINDOW.from), new Date(WINDOW.until));
}

async function storeWithTheCli(): Promise<void> {
  const env = { MONGO_URL: mongod.uri, MONGO_EVENTMAP_DB_NAME: config.eventmap.dbName, MONGO_CONTENT_DB_NAME: config.content.dbName };
  const things = { [`festival/${FESTIVAL}`]: movedTo(DAYS, fixtureLayerSets()).layerSets[0], [`festival-places/${FESTIVAL}`]: withoutExamples(movedTo(DAYS, eskaraSheet())), [`festival-window/${FESTIVAL}`]: WINDOW };
  const opened = await checkout.run(["edit", ...Object.keys(things), "--json"], env);
  expect(opened).toMatchObject({ code: 0 });
  const { edit, things: files } = JSON.parse(opened.out) as { edit: string; things: Array<{ thing: keyof typeof things; file: string }> };
  for (const { thing, file } of files) fs.writeFileSync(file, JSON.stringify(things[thing]));
  const preview = await checkout.run(["apply", edit, "--json"], env);
  expect(preview).toMatchObject({ code: 0, err: "" });
  const { confirm } = JSON.parse(preview.out) as { confirm: string };
  expect(await checkout.run(["apply", edit, "--confirm", confirm, "--note", "parity"], env)).toMatchObject({ code: 0 });
}

async function served(): Promise<Record<string, Body>> {
  const { buildTestApp } = require("../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  const app: NestExpressApplication = await buildTestApp({
    imports: appModulesUnder("src/map/layer-set/", "src/map/config/", "src/map/event/", "src/map/event-details/"),
    overrides: [{ provide: Clock, useValue: { now: () => FESTIVAL_NIGHT } }],
    role: "api",
  });
  try {
    const answers: Record<string, Body> = {};
    for (const route of ["/map/config", "/map/overlays/event", "/map/overlays/event/details"]) {
      const { status, body } = await request(app.getHttpServer()).get(route).set("Accept-Language", "ko");
      expect(status).toBe(200);
      answers[route] = body as Body;
    }
    return answers;
  } finally {
    await app.close();
  }
}

const byId = (overlays: Body[]): Body[] => [...overlays].sort((a, b) => (a.id < b.id ? -1 : 1));

beforeAll(async () => {
  mongod = await startReplicaSet();
  db = require("../../src/infra/db") as Db;
  config = require("../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  checkout = makeCheckout();
}, MONGOD_START_TIMEOUT_MS * 2);

afterAll(async () => {
  checkout?.remove();
  await db?.closeClient();
  await mongod?.stop();
}, MONGOD_STOP_TIMEOUT_MS);

it("serves a festival stored with the data CLI as it serves the same festival stored with the event map scripts", async () => {
  await startOver();
  await storeWithTheScripts();
  const scripts = await served();
  await startOver();
  await storeWithTheCli();
  const command = await served();

  expect(scripts["/map/overlays/event"]!.data.overlays).toHaveLength(77);
  expect(Object.keys(scripts["/map/overlays/event/details"]!.data.details)).toHaveLength(59);
  expect(scripts["/map/config"]!.data.layers.map(({ id }: Body) => id)).toContain("eskara26_bar");
  expect(command["/map/config"]).toEqual(scripts["/map/config"]);
  expect(byId(command["/map/overlays/event"]!.data.overlays)).toEqual(byId(scripts["/map/overlays/event"]!.data.overlays));
  expect(command["/map/overlays/event/details"]).toEqual(scripts["/map/overlays/event/details"]);
}, APP_BOOT_TIMEOUT_MS * 4);
