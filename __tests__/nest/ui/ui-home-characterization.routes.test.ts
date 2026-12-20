// docs/decisions/0011-test-strategy.md (D6)

import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import { Clock } from "../../../src/infra/clock";
import { APP_BOOT_TIMEOUT_MS, MONGOD_START_TIMEOUT_MS, assertConfigReaches, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";
import { appModulesUnder } from "../../helpers/nest/app-modules";

const store = require("../../../scripts/lib/datasets/store");

type BuildTestApp = typeof import("../../helpers/nest/build-test-app")["buildTestApp"];
type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RegistryFixture = typeof import("../../helpers/miniapps/registry-fixture");

const CLOCK: Clock = { now: () => new Date("2026-10-19T03:00:00.000Z") };

type Lang = "ko" | "en" | "zh";

const TITLES: Record<Lang, Record<"building_map" | "building_code" | "lost_found" | "inquiry", string>> = {
  ko: { building_map: "건물지도", building_code: "건물코드", lost_found: "분실물", inquiry: "문의하기" },
  en: { building_map: "Building Map", building_code: "Building Code", lost_found: "Lost & Found", inquiry: "Inquiry" },
  zh: { building_map: "建筑地图", building_code: "建筑编号", lost_found: "失物招领", inquiry: "咨询" },
};

function servedBody(lang: Lang): unknown {
  const titles = TITLES[lang];
  return {
    meta: { lang },
    data: {
      version: 1,
      sections: [
        { type: "banner_carousel", id: "home_top", aspectRatio: 2.25, autoRotateSec: 5, items: [{ type: "default" }] },
        {
          type: "tile_grid",
          id: "home_tiles",
          tiles: [
            {
              kind: "link",
              id: "building_map",
              title: titles.building_map,
              icon: { kind: "emoji", emoji: "🏢" },
              actionType: "route",
              actionValue: "/map/hssc",
            },
            {
              kind: "link",
              id: "building_code",
              title: titles.building_code,
              icon: { kind: "emoji", emoji: "🔢" },
              actionType: "route",
              actionValue: "/search",
            },
            {
              kind: "link",
              id: "lost_found",
              title: titles.lost_found,
              icon: { kind: "emoji", emoji: "🧳" },
              actionType: "webview",
              actionValue: "https://webview.skkuverse.com/skku/lostandfound",
            },
            {
              kind: "link",
              id: "inquiry",
              title: titles.inquiry,
              icon: { kind: "emoji", emoji: "💬" },
              actionType: "external",
              actionValue: "https://pf.kakao.com/_cjxexdG/chat",
            },
            { kind: "game", id: "subway-typing" },
            { kind: "game", id: "wave-run" },
          ],
        },
      ],
    },
  };
}

function fixtureLayout(): Record<string, unknown> {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/home-layout.dataset.json"), "utf8")) as Record<string, unknown>;
  delete layout._about;
  return layout;
}

let mongod: TestMongod;
let db: Db;
let app: NestExpressApplication;

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  const content = db.getClient().db(config.content.dbName);
  await store.create(content, "home-layout", fixtureLayout(), { by: "characterization@example.com", now: CLOCK.now() });
  const { fixtureRegistry } = require("../../helpers/miniapps/registry-fixture") as RegistryFixture;
  await store.create(content, "miniapps", fixtureRegistry(), { by: "characterization@example.com", now: CLOCK.now() });
}, MONGOD_START_TIMEOUT_MS);

beforeAll(async () => {
  const { buildTestApp } = require("../../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  app = await buildTestApp({
    imports: appModulesUnder("src/ui/home/"),
    overrides: [{ provide: Clock, useValue: CLOCK }],
    role: "api",
  });
}, APP_BOOT_TIMEOUT_MS);

afterAll(async () => {
  try {
    await app?.close();
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

describe("GET /ui/home over revision 1 of the stored layout", () => {
  it.each<Lang>(["ko", "en", "zh"])("answers in %s the bytes production served, cacheable by the client alone", async (lang) => {
    // Act
    const res = await request(app.getHttpServer()).get("/ui/home").set("Accept-Language", lang);

    // Assert
    expect(res.status).toBe(200);
    expect(res.body).toEqual(servedBody(lang));
    expect(res.text).toBe(JSON.stringify(servedBody(lang)));
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expect(res.headers.vary).toBe("Accept-Language, Origin");
  });
});
