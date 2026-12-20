// docs/decisions/0011-test-strategy.md (D6)
// docs/decisions/0013-runtime-data-in-mongodb.md (D2)
// docs/decisions/0015-campus-shuttles.md (D9)

import fs from "fs";
import path from "path";
import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";
import type { JongroRouteDocument } from "../../../src/bus/registry/bus-registry.document";
import { Clock } from "../../../src/infra/clock";
import { APP_BOOT_TIMEOUT_MS, MONGOD_START_TIMEOUT_MS, assertConfigReaches, startMongod, type TestMongod, MONGOD_STOP_TIMEOUT_MS } from "../../helpers/mongod";
import { appModulesUnder } from "../../helpers/nest/app-modules";
import { weakEtagOf, withBusItemMarks, withBusMarks } from "../../helpers/ui/transit-bus-marks";
import pinned from "./fixtures/transit-production.capture.json";

const store = require("../../../scripts/lib/datasets/store");

type BuildTestApp = typeof import("../../helpers/nest/build-test-app")["buildTestApp"];
type BusRegistryHelpers = typeof import("../../helpers/bus/bus-registry");
type BusStopsHelpers = typeof import("../../helpers/bus/bus-stops");
type Config = typeof import("../../../src/infra/config");
type Db = typeof import("../../../src/infra/db");
type RegistryFixture = typeof import("../../helpers/miniapps/registry-fixture");
type RouteAttributesHelpers = typeof import("../../helpers/bus/route-attributes");

type Lang = "ko" | "en" | "zh";
const LANGS: Lang[] = ["ko", "en", "zh"];
const captured = { ko: withBusItemMarks(pinned.ko), en: withBusItemMarks(pinned.en), zh: withBusItemMarks(pinned.zh) };

interface ItemBody {
  kind: string;
  id: string;
}
interface SectionBody {
  id: string;
  items: ItemBody[];
}
interface TransitBody {
  meta: { lang: Lang };
  data: { version: number; sections: SectionBody[] };
}

const CLOCKS = {
  capturedAt: new Date("2026-10-19T14:05:27.000Z"),
  commuteRunMorning: new Date("2026-10-20T01:00:00.000Z"),
  beforeCommuteOpens: new Date("2026-10-12T02:54:59.000Z"),
  fasttrackWeek: new Date("2026-03-03T03:00:00.000Z"),
};
type ClockName = keyof typeof CLOCKS;

const FASTTRACK_TEXTS: Record<Lang, { label: string; subtitle: string }> = {
  ko: { label: "패스트트랙", subtitle: "테스트 버스" },
  en: { label: "Fasttrack", subtitle: "Test Bus" },
  zh: { label: "快速通道", subtitle: "测试巴士" },
};

function fasttrackItem(lang: Lang): ItemBody {
  const { label, subtitle } = FASTTRACK_TEXTS[lang];
  return {
    kind: "bus",
    id: "bus:fasttrack",
    groupId: "fasttrack",
    title: label,
    subtitle,
    mark: null,
    icon: { type: "shuttle", color: "E65100", text: label },
    action: { actionType: "route", actionValue: "/bus/schedule?groupId=fasttrack" },
  } as ItemBody;
}

function fixtureLayout(): Record<string, unknown> {
  const layout = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/transit-layout.dataset.json"), "utf8")) as Record<string, unknown>;
  delete layout._about;
  return layout;
}

function capturedBody(lang: Lang): TransitBody {
  return withBusMarks(structuredClone(pinned[lang].body)) as TransitBody;
}

const sectionOf = (body: TransitBody, id: string): SectionBody => body.data.sections.find((section) => section.id === id)!;

function bodyBeforeCommuteOpens(lang: Lang): TransitBody {
  const body = capturedBody(lang);
  const nsc = sectionOf(body, "nsc");
  nsc.items = nsc.items.filter((item) => item.id !== "bus:commute" && item.id !== "group:commute-stations");
  return body;
}

function bodyInFasttrackWeek(lang: Lang): TransitBody {
  const body = bodyBeforeCommuteOpens(lang);
  sectionOf(body, "campus").items.push(fasttrackItem(lang));
  return body;
}

let mongod: TestMongod;
let db: Db;
const apps = new Map<ClockName, NestExpressApplication>();

beforeAll(async () => {
  mongod = await startMongod();
  db = require("../../../src/infra/db") as Db;
  const config = require("../../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  const { storedJongroRouteDocuments } = require("../../helpers/bus/bus-registry") as BusRegistryHelpers;
  await db
    .getClient()
    .db(config.mongo.dbName)
    .collection<JongroRouteDocument>(config.mongo.collections.jongroRoutes)
    .insertMany(storedJongroRouteDocuments());
  const content = db.getClient().db(config.content.dbName);
  await store.create(content, "transit-layout", fixtureLayout(), { by: "characterization@example.com", now: CLOCKS.capturedAt });
  const { fixtureRegistry } = require("../../helpers/miniapps/registry-fixture") as RegistryFixture;
  await store.create(content, "miniapps", fixtureRegistry(), { by: "characterization@example.com", now: CLOCKS.capturedAt });
  const { routeAttributesFixture } = require("../../helpers/bus/route-attributes") as RouteAttributesHelpers;
  await store.create(content, "jongro-route-attributes", routeAttributesFixture(), { by: "characterization@example.com", now: CLOCKS.capturedAt });
  const { busStopsFixture } = require("../../helpers/bus/bus-stops") as BusStopsHelpers;
  await store.create(content, "bus-stops", busStopsFixture(), { by: "characterization@example.com", now: CLOCKS.capturedAt });
}, MONGOD_START_TIMEOUT_MS);

beforeAll(async () => {
  const { buildTestApp } = require("../../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  for (const [name, at] of Object.entries(CLOCKS) as Array<[ClockName, Date]>) {
    const clock: Clock = { now: () => at };
    apps.set(
      name,
      await buildTestApp({
        imports: appModulesUnder("src/scheduling/", "src/ui/transit/"),
        overrides: [{ provide: Clock, useValue: clock }],
        role: "api",
      }),
    );
  }
}, APP_BOOT_TIMEOUT_MS * 4);

afterAll(async () => {
  try {
    for (const app of apps.values()) await app.close();
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

const transitAt = (clock: ClockName, lang: Lang) =>
  request(apps.get(clock)!.getHttpServer()).get("/ui/home/transit").set("Accept-Language", lang);

describe("GET /ui/home/transit with the commute card open", () => {
  it.each(LANGS.flatMap((lang) => (["capturedAt", "commuteRunMorning"] as const).map((clock) => [lang, clock] as const)))(
    "answers in %s at %s the bytes and ETag production served, cacheable by the client alone",
    async (lang, clock) => {
      // Act
      const res = await transitAt(clock, lang);

      // Assert
      expect(res.status).toBe(captured[lang].status);
      expect(res.body).toEqual(captured[lang].body);
      expect(res.text).toBe(JSON.stringify(captured[lang].body));
      expect(res.headers["cache-control"]).toBe("private, max-age=300");
      expect(res.headers.vary).toBe("Accept-Language, Origin");
      expect(res.headers.etag).toBe(captured[lang].etag);
    },
  );
});

describe("GET /ui/home/transit before the commute card opens", () => {
  it.each(LANGS)("answers in %s without the commute card or the stations visible with it", async (lang) => {
    // Act
    const res = await transitAt("beforeCommuteOpens", lang);

    // Assert
    expect(res.status).toBe(200);
    expect(res.text).toBe(JSON.stringify(bodyBeforeCommuteOpens(lang)));
    expect(sectionOf(res.body, "nsc").items.map((item) => item.id)).toEqual(["subway:sungkyunkwan"]);
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expect(res.headers.vary).toBe("Accept-Language, Origin");
    expect(res.headers.etag).toBe(weakEtagOf(res.text));
  });
});

describe("GET /ui/home/transit in fasttrack's week", () => {
  it.each(LANGS)("answers in %s with the fasttrack card after the campus shuttle's", async (lang) => {
    // Act
    const res = await transitAt("fasttrackWeek", lang);

    // Assert
    expect(res.status).toBe(200);
    expect(res.text).toBe(JSON.stringify(bodyInFasttrackWeek(lang)));
    expect(sectionOf(res.body, "campus").items.map((item) => item.id)).toEqual(["bus:campus", "bus:fasttrack"]);
    expect(res.headers["cache-control"]).toBe("private, max-age=300");
    expect(res.headers.vary).toBe("Accept-Language, Origin");
    expect(res.headers.etag).toBe(weakEtagOf(res.text));
  });
});
