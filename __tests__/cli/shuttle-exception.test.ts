import fs from "node:fs";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Collection, Db as Database, Document } from "mongodb";
import request from "supertest";
import { Clock } from "../../src/infra/clock";
import { confirming, makeCheckout, next, type Checkout, type Ran } from "../helpers/cli/checkout";
import type { Doc } from "../helpers/cli/data-cli";
import { APP_BOOT_TIMEOUT_MS, assertConfigReaches, MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startReplicaSet, type TestMongod } from "../helpers/mongod";
import { appModulesUnder } from "../helpers/nest/app-modules";

type BuildTestApp = typeof import("../helpers/nest/build-test-app")["buildTestApp"];
type BusStopsHelpers = typeof import("../helpers/bus/bus-stops");
type Config = typeof import("../../src/infra/config");
type Db = typeof import("../../src/infra/db");
type RestDaysHelpers = typeof import("../helpers/calendar/rest-days");
type ScheduleContentHelpers = typeof import("../helpers/bus/schedule-content");
type ShuttleFactsHelpers = typeof import("../helpers/bus/shuttle-facts");

interface ServiceDay {
  label: string | null;
  notices: Array<{ style: string; text: string }>;
  runs: Doc[];
}
type ShuttleDays = Record<string, ServiceDay>;

const NOW = new Date("2026-12-21T16:30:00Z");
const DAY = "2026-12-23";
const THING = `shuttle-exception/${DAY}`;
const SLOW_TEST_MS = 60_000;
const SEEDED = { by: "seed@example.com", now: new Date("2026-12-01T00:00:00Z") };
const SNOW: ServiceDay = { label: null, notices: [{ style: "warning", text: "폭설로 오늘은 운행하지 않아요" }], runs: [] };

const run = (time: string, busCount = 1): Doc => ({ time, routeType: "regular", busCount, notes: null, stopTimes: [time, null] });
const REGULAR_RUN = run("13:30");
const EXTRA_RUNS = [run("10:30"), run("11:00", 2), run("11:30", 2), run("12:00", 2), run("12:30"), run("13:00", 2)];
const ASSEMBLY = { style: "info", text: "원활한 연석전체학생총회 참여를 위해 12/23(수) 자→인 셔틀을 11대 운행해요. 탑승 장소는 기존과 같아요." };

const clockAt = (at: Date): string =>
  `--import=data:text/javascript,${encodeURIComponent(`const Real = Date; const ahead = ${at.getTime()} - Real.now(); globalThis.Date = class Date extends Real { constructor(...given) { super(...(given.length === 0 ? [Real.now() + ahead] : given)); } static now() { return Real.now() + ahead; } };`)}`;

let mongod: TestMongod;
let db: Db;
let config: Config;
let checkout: Checkout;
let env: Record<string, string>;
let bus: Database;
let content: Database;
let overrides: Collection;

const cli = (...args: string[]): Promise<Ran> => checkout.run(args, env);
const storedOverrides = (): Promise<Doc[]> => overrides.find({}, { projection: { _id: 0 } }).sort({ serviceId: 1 }).toArray();

async function edit(change: (file: ShuttleDays) => void): Promise<{ edited: string; file: ShuttleDays; opened: Ran }> {
  const opened = await cli("edit", THING);
  expect(opened).toMatchObject({ code: 0, err: "" });
  const at = /^ {2}(\/.*\.json)$/m.exec(opened.out)![1]!;
  const file = JSON.parse(fs.readFileSync(at, "utf8")) as ShuttleDays;
  change(file);
  fs.writeFileSync(at, JSON.stringify(file, null, 2));
  return { edited: next(opened)[1]!, file, opened };
}

async function confirm(preview: Ran): Promise<Ran> {
  expect(preview).toMatchObject({ code: 0, err: "" });
  const stored = await cli(...confirming(preview));
  expect(stored).toMatchObject({ code: 0, err: "", out: expect.stringContaining("STORED") });
  return stored;
}

const stopBoth = (file: ShuttleDays): void => void Object.assign(file, { "campus-inja": SNOW, "campus-jain": SNOW });

function addExtraRuns(file: ShuttleDays): void {
  file["campus-jain"]!.runs.unshift(...EXTRA_RUNS);
  file["campus-jain"]!.notices.push(ASSEMBLY);
}

/** What the app gets for the day, without what the server adds to every run and notice of its own. */
async function servedDay(serviceId: string): Promise<{ display: string } & ServiceDay> {
  const { buildTestApp } = require("../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  const clock: Clock = { now: () => NOW };
  const app: NestExpressApplication = await buildTestApp({ imports: appModulesUnder("src/scheduling/", "src/bus/"), overrides: [{ provide: Clock, useValue: clock }], role: "api" });
  try {
    const { status, body } = await request(app.getHttpServer()).get(`/bus/schedule/data/${serviceId}/smart`);
    expect(status).toBe(200);
    const { display, label, notices, schedule } = (body.data.days as Doc[]).find(({ date }) => date === DAY)!;
    const said = (notices as Doc[]).filter(({ source }) => source !== "service").map(({ style, text }) => ({ style, text }));
    return { display, label, notices: said, runs: (schedule as Doc[]).map(({ time, routeType, busCount, notes, stopTimes }) => ({ time, routeType, busCount, notes, stopTimes })) };
  } finally {
    await app.close();
  }
}

async function storeCampusWinter(version: number, injaTime: string): Promise<void> {
  const { asTermVersion, shuttleTermVersion } = require("../helpers/bus/shuttle-facts") as ShuttleFactsHelpers;
  const winter = asTermVersion(shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), { year: 2026, kind: "winter" }, version);
  for (const service of winter.facts.services) service.timetable = [{ days: [1, 2, 3, 4, 5], runs: [service.id === "campus-jain" ? REGULAR_RUN : run(injaTime)] }];
  await bus.collection("content_terms").insertOne(winter as Document);
}

async function suspend(serviceId: string, window: { from: string; until: string }): Promise<void> {
  await content.collection("datasets").updateOne({ _id: "bus-service-notices" as never }, { $set: { [`data.services.${serviceId}.suspend`]: window }, $inc: { revision: 1 } });
}

beforeAll(async () => {
  mongod = await startReplicaSet();
  db = require("../../src/infra/db") as Db;
  config = require("../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  bus = db.getClient().db(config.mongo.dbName);
  content = db.getClient().db(config.content.dbName);
  overrides = bus.collection("bus_overrides");
  await overrides.createIndex({ serviceId: 1, date: 1 }, { unique: true });
  env = {
    MONGO_URL: mongod.uri,
    MONGO_DB_NAME_BUS_CAMPUS: config.mongo.dbName,
    MONGO_CONTENT_DB_NAME: config.content.dbName,
    MONGO_NOTICES_DB_NAME: config.notices.dbName,
    MONGO_BUILDING_DB_NAME: config.building.dbName,
    MONGO_EVENTMAP_DB_NAME: config.eventmap.dbName,
    NODE_OPTIONS: clockAt(NOW),
  };
  checkout = makeCheckout();
}, MONGOD_START_TIMEOUT_MS * 2);

afterAll(async () => {
  try {
    checkout?.remove();
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  const { busStopsFixture } = require("../helpers/bus/bus-stops") as BusStopsHelpers;
  const { serviceNoticesFixture } = require("../helpers/bus/schedule-content") as ScheduleContentHelpers;
  const { restDaysFixture } = require("../helpers/calendar/rest-days") as RestDaysHelpers;
  await Promise.all([overrides, bus.collection("content_terms"), content.collection("datasets"), content.collection("data_changes")].map((each) => each.deleteMany({})));
  const datasets = { "bus-service-notices": serviceNoticesFixture(), "skku-rest-days": restDaysFixture(), "bus-stops": busStopsFixture() };
  await content.collection("datasets").insertMany(Object.entries(datasets).map(([name, data]) => ({ _id: name as never, revision: 1, data, updatedAt: SEEDED.now, updatedBy: SEEDED.by })));
  await storeCampusWinter(1, "10:00");
}, APP_BOOT_TIMEOUT_MS);

describe("bin/skkuverse-server: one day of shuttles", () => {
  it(
    "stops both campus shuttles with a notice, and the app gets what the file said",
    async () => {
      const { edited, file } = await edit(stopBoth);
      const preview = await cli("apply", edited);
      const untouched = await storedOverrides();
      await confirm(preview);

      expect(preview.out).toContain('- campus-jain.runs[0]  {"time":"13:30"');
      expect(untouched).toEqual([]);
      expect(await storedOverrides()).toEqual(["campus-inja", "campus-jain"].map((serviceId) => ({ serviceId, date: DAY, type: "noService", label: null, notices: SNOW.notices })));
      expect(await servedDay("campus-inja")).toEqual({ display: "noService", ...file["campus-inja"] });
      expect(await servedDay("campus-jain")).toEqual({ display: "noService", ...file["campus-jain"] });
    },
    SLOW_TEST_MS,
  );

  it(
    "adds ten buses beside the regular run, as on 2026-12-23, and leaves the other shuttles alone",
    async () => {
      const { edited, file } = await edit(addExtraRuns);
      const preview = await cli("apply", edited);
      await confirm(preview);

      expect(preview.out.match(/^ +\+ campus-jain\.runs\[\d\]/gm)).toHaveLength(EXTRA_RUNS.length);
      expect(preview.out).not.toContain("campus-inja");
      expect(await storedOverrides()).toEqual([{ serviceId: "campus-jain", date: DAY, type: "replace", label: null, notices: [ASSEMBLY], entries: [...EXTRA_RUNS, REGULAR_RUN] }]);
      expect(await servedDay("campus-jain")).toEqual({ display: "schedule", ...file["campus-jain"] });
      expect(await servedDay("campus-inja")).toEqual({ display: "schedule", ...file["campus-inja"] });
    },
    SLOW_TEST_MS,
  );

  it(
    "takes the exceptions of the date away, and undo puts them back",
    async () => {
      const usual = await servedDay("campus-jain");
      await confirm(await cli("apply", (await edit(addExtraRuns)).edited));
      const [exceptions, served] = [await storedOverrides(), await servedDay("campus-jain")];

      await confirm(await cli("remove", THING));
      const removed = [await storedOverrides(), await servedDay("campus-jain")];
      await confirm(await cli("undo", "2"));

      expect(removed).toEqual([[], usual]);
      expect([await storedOverrides(), await servedDay("campus-jain")]).toEqual([exceptions, served]);
    },
    SLOW_TEST_MS,
  );

  it(
    "takes one shuttle's exception away when its file goes back to the usual day, and undo puts it back",
    async () => {
      const { file: usual } = await edit(() => {});
      await confirm(await cli("apply", (await edit(stopBoth)).edited));

      await confirm(await cli("apply", (await edit((file) => void (file["campus-inja"] = usual["campus-inja"]!))).edited));
      const left = await storedOverrides();
      await confirm(await cli("undo", "2"));

      expect(left.map(({ serviceId }) => serviceId)).toEqual(["campus-jain"]);
      expect((await storedOverrides()).map(({ serviceId }) => serviceId)).toEqual(["campus-inja", "campus-jain"]);
    },
    SLOW_TEST_MS,
  );

  it("undoes a first exception by deleting it", async () => {
    await confirm(await cli("apply", (await edit(stopBoth)).edited));

    await confirm(await cli("undo", "1"));

    expect(await storedOverrides()).toEqual([]);
  });

  it("changes nothing for a file left as it was", async () => {
    const preview = await cli("apply", (await edit(() => {})).edited);

    expect(preview).toMatchObject({ code: 0, out: expect.stringContaining("nothing would change") });
  });

  it("refuses a day without runs that does not say why, and a past or impossible date", async () => {
    const { edited } = await edit((file) => void (file["campus-inja"]!.runs = []));

    const [silent, past, impossible] = await Promise.all([cli("apply", edited), cli("edit", "shuttle-exception/2026-12-21"), cli("edit", "shuttle-exception/2027-02-29")]);

    expect([silent, past, impossible].map(({ code, out }) => [code, out])).toEqual(Array(3).fill([1, ""]));
    expect(silent.err).toContain("campus-inja.notices  must say why");
    expect(past.err).toContain("2026-12-21 is before today 2026-12-22 (KST)");
    expect(impossible.err).toContain("2027-02-29 is not a calendar date");
    expect(await storedOverrides()).toEqual([]);
  });

  it("refuses a file whose shuttle got another timetable since, and stores no exception for it", async () => {
    const { edited } = await edit((file) => void (file["campus-jain"] = SNOW));
    await storeCampusWinter(2, "10:05");

    const refused = await cli("apply", edited);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(new RegExp(`^REFUSED {2}${THING}`)) });
    expect(next(refused)).toEqual(["edit", THING]);
    expect(await storedOverrides()).toEqual([]);
  });

  it("says a shuttle is suspended, refuses to change it, and still changes the others", async () => {
    await suspend("campus-jain", { from: "2026-12-21", until: "2026-12-31" });
    const { edited, opened } = await edit(addExtraRuns);

    const refused = await cli("apply", edited);
    await confirm(await cli("apply", (await edit((file) => void (file["campus-inja"] = SNOW))).edited));

    expect(opened.out).toContain("campus-jain: 2026-12-23 is never shown: the service is suspended until it resumes on 2027-01-01");
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining("the service is suspended until it resumes on 2027-01-01") });
    expect((await storedOverrides()).map(({ serviceId }) => serviceId)).toEqual(["campus-inja"]);
  });

  it("checks the days ahead only, and warns of an exception that a later suspension hides", async () => {
    await confirm(await cli("apply", (await edit(addExtraRuns)).edited));
    await overrides.insertOne({ serviceId: "campus-inja", date: "2026-10-01", type: "noService", label: null, notices: [], entries: [{ index: 1, wrong: true }] });
    await suspend("campus-jain", { from: "2026-12-21", until: "2026-12-31" });

    const checked = await cli("check", "shuttle-exception");

    expect(checked).toMatchObject({ code: 0, err: "" });
    expect(checked.out).toMatch(/^warning {2}shuttle-exception\/2026-12-23 {2}campus-jain {2}2026-12-23 is never shown/m);
    expect(checked.out).not.toContain("2026-10-01");
  });
});
